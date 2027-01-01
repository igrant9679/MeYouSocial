// Next.js instrumentation hook — runs once when the Node server boots.
// Starts the periodic sweeps: autopilot, the social scheduler, the metrics
// rollup, and the analytics/social-performance pull.
//
// EVERY sweep runs inside a distributed lock (src/lib/lock.ts). Without one,
// each timer fires on every replica — and these are not harmless duplicates:
// the social sweep publishes to a real audience. The lock is held for the whole
// run, not just to elect a leader, and is per-sweep so a slow autopilot can't
// block the 60-second social tick.
//
// With REDIS_URL set the lock is cross-replica. Without it, it degrades to an
// in-process mutex — the previous behaviour, safe on one replica only — and
// says so loudly at boot.

// NOTE: nothing may be imported statically here that touches Node built-ins.
// Next compiles this file for the EDGE runtime as well as Node, and the lock
// reaches `node:net`/`node:tls`/`node:crypto` through the Redis client — which
// Edge has no implementation for. A static import puts those in the Edge graph
// and the build reports "Ecmascript file had an error" for each one, even
// though `register()` returns early off-Node and they are never executed.
// Everything below is therefore imported dynamically, AFTER the runtime guard.

type Guarded = (name: string, ttlMs: number, body: () => Promise<void>) => () => Promise<void>;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Where a start-up's time went, counted from the container's start: migrate prints its own
  // lines, the seed prints "[seed] done in …", and this says when the server came up. The
  // 2026-11-19 deploy of fdc530c failed the health check with nothing in the log between migrate
  // and the deadline. Dynamic import for the same Edge reason as everything below; never throws.
  try {
    const { containerUpLabel } = await import("@/lib/boot-clock");
    const label = containerUpLabel();
    console.log(`[boot] server up after ${process.uptime().toFixed(1)} s in this process${label ? ` (${label})` : ""}`);
  } catch {
    // A timing line is never worth a failed boot.
  }
  // PRF-01: the first visit to a page after a deploy took 6–30 s while its
  // server chunks loaded. Request each page once at boot (signed out — the
  // module still loads before the sign-in redirect), production only.
  if (process.env.NODE_ENV === "production") setTimeout(() => void warmRoutes(), 5_000);
  if (process.env.AUTOPILOT === "off") {
    console.log("[autopilot] disabled via AUTOPILOT=off");
    return;
  }

  const globals = globalThis as unknown as {
    __autopilotTimer?: ReturnType<typeof setInterval>;
    __socialTimer?: ReturnType<typeof setInterval>;
    __noticesTimer?: ReturnType<typeof setInterval>;
    __brandCheckTimer?: ReturnType<typeof setInterval>;
    __metricsTimer?: ReturnType<typeof setInterval>;
    __accountHealthTimer?: ReturnType<typeof setInterval>;
    __analyticsTimer?: ReturnType<typeof setInterval>;
    __jobsTimer?: ReturnType<typeof setInterval>;
    __digestTimer?: ReturnType<typeof setInterval>;
    __weeklyChatsTimer?: ReturnType<typeof setInterval>;
    __reportsTimer?: ReturnType<typeof setInterval>;
    __clientNoticesTimer?: ReturnType<typeof setInterval>;
    __memberNoticesTimer?: ReturnType<typeof setInterval>;
    __reviewsTimer?: ReturnType<typeof setInterval>;
    __websiteTimer?: ReturnType<typeof setInterval>;
    __uploadsTimer?: ReturnType<typeof setInterval>;
    __thumbTestsTimer?: ReturnType<typeof setInterval>;
  };
  if (globals.__autopilotTimer) return; // HMR / double-register guard

  // Safe here: we're past the NEXT_RUNTIME guard, so this only ever loads on Node.
  const { withLock, lockBackend } = await import("@/lib/lock");
  console.log(`[lock] sweep locking backend: ${lockBackend()}`);

  /**
   * Wrap a sweep so it (a) takes the lock, (b) never throws into the timer, and
   * (c) stays quiet when it simply lost the race — on a multi-replica
   * deployment the losing replicas skip every tick, and logging that would
   * drown the logs it shares with the work that actually ran.
   */
  const guarded: Guarded = (name, ttlMs, body) => async () => {
    try {
      const out = await withLock(name, body, { ttlMs });
      if (!out.ran && out.reason === "unavailable") {
        console.warn(`[${name}] skipped — lock store unreachable; will retry next tick`);
      }
    } catch (e) {
      console.error(`[${name}] sweep failed:`, e instanceof Error ? e.message : e);
    }
  };

  const intervalMin = Math.max(5, parseInt(process.env.AUTOPILOT_INTERVAL_MIN ?? "30", 10) || 30);
  const { runAutopilotSweep } = await import("@/lib/blog-autopilot");

  // TTL exceeds any plausible run; the heartbeat extends it if one runs long,
  // and a hard-killed replica frees the lock within the TTL rather than after
  // however long the job might have taken.
  const sweep = guarded("autopilot", 10 * 60_000, async () => {
    await runAutopilotSweep();
  });

  // First sweep shortly after boot (let migrations/seed settle), then steady.
  setTimeout(sweep, 2 * 60 * 1000);
  globals.__autopilotTimer = setInterval(sweep, intervalMin * 60 * 1000);
  console.log(`[autopilot] scheduler armed — every ${intervalMin} min`);

  // Social scheduler runs on its own tighter cadence so scheduled posts publish
  // close to their time (the autopilot's 30-min cadence would be too coarse).
  const socialSec = Math.max(30, parseInt(process.env.SOCIAL_SWEEP_SEC ?? "60", 10) || 60);
  // The one sweep with an irreversible side effect: it posts publicly. TTL is
  // kept under the tick interval's own safety margin but well above a normal
  // run, and `publishDueSocialPosts` ALSO makes an atomic per-post status claim
  // — belt and braces, because a duplicate here reaches a real audience.
  const socialSweep = guarded("social", 5 * 60_000, async () => {
    const { publishDueSocialPosts, reconcileStuckSocialPosts } = await import("@/lib/social/publish");
    const n = await publishDueSocialPosts();
    if (n > 0) console.log(`[social] published ${n} due post(s)`);
    // Posts left in "publishing" (a killed container, a leg never reported)
    // are settled from Zernio's own record. Reads only — it never sends.
    const settled = await reconcileStuckSocialPosts().catch((e) => {
      console.error("[social] reconcile failed:", e instanceof Error ? e.message : e);
      return 0;
    });
    if (settled > 0) console.log(`[social] settled ${settled} post(s) stuck in publishing`);
    // Sends that never got an answer (a timeout) are looked up in Zernio's own
    // list of posts — every few hours, not every tick. Reads only.
    const { settleUnansweredSends } = await import("@/lib/social/unanswered");
    const looked = await settleUnansweredSends().catch((e) => {
      console.error("[social] looking up unanswered sends failed:", e instanceof Error ? e.message : e);
      return [];
    });
    if (looked.length) console.log(`[social] unanswered sends: ${looked.map((o) => `${o.postId} ${o.verdict}`).join(", ")}`);
    // Evergreen refill rides the same lock: it writes scheduled posts, so it
    // must never race the publisher or run on two replicas at once. Opt-in per
    // workspace (social:evergreen_fill) — the sweep no-ops cheaply otherwise.
    const { recycleEvergreenPosts } = await import("@/lib/social/evergreen");
    const r = await recycleEvergreenPosts();
    if (r > 0) console.log(`[social] recycled ${r} evergreen post(s) into free slots`);
  });
  globals.__socialTimer = setInterval(socialSweep, socialSec * 1000);
  console.log(`[social] scheduler armed — every ${socialSec}s`);

  // The brand check: scheduled and waiting posts read against the company's own
  // rules ahead of their time. Its own lock, so a slow model never delays a send.
  const brandSweep = guarded("brand-check", 10 * 60_000, async () => {
    const { checkUpcomingPosts } = await import("@/lib/social/brand-hold");
    const { read, held } = await checkUpcomingPosts();
    if (read) console.log(`[brand-check] read ${read} post(s), held ${held}`);
    // Articles in review or at final approval (2026-12-30): a broken rule is one of the article's checks.
    const { checkWaitingArticles } = await import("@/lib/article-brand-read");
    const articles = await checkWaitingArticles();
    if (articles.read) console.log(`[brand-check] read ${articles.read} article(s)`);
  });
  globals.__brandCheckTimer = setInterval(brandSweep, 60 * 1000);

  // Notices whose matter is settled close themselves. Reads and marks only: it runs while the engine is paused too.
  const noticesSweep = guarded("notices", 5 * 60_000, async () => {
    const { settleAllNotices } = await import("@/lib/notice-settle-run");
    const n = await settleAllNotices();
    if (n) console.log(`[notices] closed ${n} settled notice(s)`);
    // A Facebook or Instagram message nobody has answered, before the 24 hours for a reply are over.
    const { remindAboutMessages } = await import("@/lib/social/message-notices-run");
    const r = await remindAboutMessages();
    if (r) console.log(`[messages] reminded about ${r} message(s)`);
    // A finished article whose day has come, where only a person can put it on the website.
    const { tellDaysThatCame } = await import("@/lib/web-handoff-data");
    const d = await tellDaysThatCame();
    if (d) console.log(`[website] told about ${d} article(s) whose day has come`);
  });
  setTimeout(noticesSweep, 60 * 1000);
  globals.__noticesTimer = setInterval(noticesSweep, 3 * 60 * 1000);

  // New reviews on Google and Facebook, for where no notice of them comes. Reads there; tells the team here.
  const reviewsSweep = guarded("reviews", 10 * 60_000, async () => {
    const { watchReviews } = await import("@/lib/social/review-watch");
    const n = await watchReviews();
    if (n) console.log(`[reviews] told about ${n} new review(s)`);
    // A comment whose notice named its post by another id than Engage's list does.
    const { placeAllComments } = await import("@/lib/social/comment-place");
    const c = await placeAllComments();
    if (c) console.log(`[comments] filed ${c} under the post they stand on`);
  });
  setTimeout(reviewsSweep, 4 * 60 * 1000);
  globals.__reviewsTimer = setInterval(reviewsSweep, 60 * 60 * 1000);

  // Finished articles that a person puts on the website by hand: is one there by now? Reads the company's own site only.
  const websiteSweep = guarded("website-look", 20 * 60_000, async () => {
    const { watchWebsites } = await import("@/lib/seen-live-run");
    const n = await watchWebsites();
    if (n) console.log(`[website] found ${n} finished article(s) on their website`);
    // Buyers' questions to the AI assistants, each week, where an admin ticked it.
    const { askWhenDue } = await import("@/lib/ai-answers-run");
    const a = await askWhenDue();
    if (a) console.log(`[ai-answers] asking for ${a} workspace(s)`);
  });
  setTimeout(websiteSweep, 7 * 60 * 1000);
  globals.__websiteTimer = setInterval(websiteSweep, 3 * 60 * 60 * 1000);

  // Background-job worker. Two responsibilities, both impossible before the
  // queue became durable: requeue jobs abandoned mid-run (a redeploy kills the
  // container that was executing them) and pick up anything enqueued by a
  // process that has since gone away.
  //
  // ⚠ Handlers must be registered HERE. They are otherwise registered as a side
  // effect of importing a server-action module, and this boot path imports
  // none — so a claimed row would find no handler and fail as a "deploy
  // problem" that isn't one.
  const jobsSec = Math.max(10, parseInt(process.env.JOBS_SWEEP_SEC ?? "20", 10) || 20);
  const { registerAllJobs, jobs } = await import("@/lib/jobs");
  await registerAllJobs();
  // TTL comfortably exceeds a bounded sweep (5 jobs) of slow LLM work. A tick
  // that arrives while one is still running simply loses the lock and skips,
  // which is the intended behaviour rather than a queue-up.
  const jobsSweep = guarded("jobs", 15 * 60_000, async () => {
    const { recovered, ran } = await jobs.sweep();
    if (recovered || ran) console.log(`[jobs] swept — ${recovered} recovered, ${ran} run`);
  });
  // Runs promptly at boot ON PURPOSE: the jobs most needing recovery are the
  // ones the restart just interrupted.
  setTimeout(jobsSweep, 15 * 1000);
  globals.__jobsTimer = setInterval(jobsSweep, jobsSec * 1000);
  console.log(`[jobs] worker armed — every ${jobsSec}s`);

  // Attached files (E-ENG-13): uploads nobody came back to, readings that stopped,
  // files saved before the app could read them. And once at boot, prove the
  // parsers load on this machine (lib/documents/read.ts).
  const uploadsSweep = guarded("uploads", 10 * 60_000, async () => {
    const { sweepUploads } = await import("@/lib/storage/chunked");
    const { dropped, started } = await sweepUploads();
    if (dropped || started) console.log(`[uploads] ${dropped} abandoned upload(s) dropped, ${started} file(s) sent to be read`);
  });
  setTimeout(() => {
    void import("@/lib/documents/read").then((m) => m.recordReaderCheck()).catch((e) => console.error("[documents] reader check failed:", e instanceof Error ? e.message : e));
  }, 20 * 1000);
  setTimeout(uploadsSweep, 90 * 1000);
  globals.__uploadsTimer = setInterval(uploadsSweep, 30 * 60_000);

  // Thumbnail tests (E-VID-05): rotate a test whose window is up, read new
  // reach days, score the ones whose reports are in. Every three hours is
  // plenty — windows are days long and YouTube's reports arrive daily.
  const thumbTestsSweep = guarded("thumbnail-tests", 20 * 60_000, async () => {
    const { advanceThumbnailTests } = await import("@/lib/youtube/thumbnail-test");
    const { rotated, scored } = await advanceThumbnailTests();
    if (rotated || scored) console.log(`[thumbnail-tests] ${rotated} rotated, ${scored} scored`);
  });
  setTimeout(thumbTestsSweep, 5 * 60_000);
  globals.__thumbTestsTimer = setInterval(thumbTestsSweep, 3 * 60 * 60_000);

  // Metrics rollup — freezes point-in-time values (WIP, stalls) so trends have a
  // real history. Upserts per (workspace, day, metric), so running it several
  // times a day just refreshes today's row; hourly keeps it current on a
  // long-lived process without waiting for a restart.
  const metricsMin = Math.max(15, parseInt(process.env.METRICS_ROLLUP_MIN ?? "60", 10) || 60);
  const metricsSweep = guarded("metrics", 10 * 60_000, async () => {
    const { rollupAllWorkspaces } = await import("@/lib/metrics/rollup");
    const { workspaces, rows } = await rollupAllWorkspaces();
    console.log(`[metrics] rolled up ${rows} metric row(s) across ${workspaces} workspace(s)`);
    // Recommendations ride the same cadence: they're derived from the metrics
    // that were just refreshed, so generating here keeps the two consistent.
    // They share the lock too — auto-apply must not run twice.
    const { sweepRecommendations } = await import("@/lib/recommendations");
    const { created, applied } = await sweepRecommendations();
    if (created || applied) {
      console.log(`[recommendations] ${created} new, ${applied} auto-applied`);
    }
    // Deleted workspaces past their restore window are purged (E-SEC-14) —
    // under this lock, in its own try so a provider outage can't stop the rest.
    try {
      const { purgeDueWorkspaces } = await import("@/lib/workspace-lifecycle");
      const purged = await purgeDueWorkspaces();
      if (purged) console.log(`[workspaces] purged ${purged} deleted workspace(s)`);
    } catch (e) {
      console.error("[workspaces] purge failed:", e instanceof Error ? e.message : e);
    }
    // Idle editors and viewers lose access where a workspace chose it (E-SEC-18).
    try {
      const { expireIdleMembers } = await import("@/lib/access-policy");
      const expired = await expireIdleMembers();
      if (expired) console.log(`[access] ${expired} idle membership(s) expired`);
    } catch (e) {
      console.error("[access] expiry failed:", e instanceof Error ? e.message : e);
    }
  });
  setTimeout(metricsSweep, 3 * 60 * 1000);
  globals.__metricsTimer = setInterval(metricsSweep, metricsMin * 60 * 1000);
  console.log(`[metrics] rollup armed — every ${metricsMin} min`);

  // Social account health — reads each workspace's accounts back from Zernio
  // and notifies when one STOPS being able to publish. Without this the first
  // sign of a dead token is a failed post, which is how CommunityForce's
  // Facebook outage was found twice in one day on 2026-08-07.
  //
  // Half-hourly: it's one listing call per workspace, and a token that dies
  // now matters at the next slot, not the next second. It shares no lock with
  // the publisher because it only ever writes account rows.
  const healthMin = Math.max(10, parseInt(process.env.ACCOUNT_HEALTH_MIN ?? "30", 10) || 30);
  const healthSweep = guarded("account-health", 5 * 60_000, async () => {
    const { sweepAccountHealth } = await import("@/lib/social/account-health");
    const { workspaces, alerted } = await sweepAccountHealth();
    if (alerted > 0) console.log(`[account-health] ${alerted} account(s) newly broken across ${workspaces} workspace(s)`);
  });
  setTimeout(healthSweep, 90 * 1000);
  globals.__accountHealthTimer = setInterval(healthSweep, healthMin * 60 * 1000);
  console.log(`[account-health] armed — every ${healthMin} min`);

  // Analytics sync (Search Console / GA4 → BlogSnapshot). Its own, slower
  // cadence: GSC data lags ~2 days and is revised for a while, so polling it
  // hourly would burn quota to re-fetch the same numbers. No-ops cheaply when
  // no workspace has a connector configured.
  const syncMin = Math.max(30, parseInt(process.env.ANALYTICS_SYNC_MIN ?? "360", 10) || 360);
  // Longest TTL of the four: these make many sequential external API calls.
  const analyticsSweep = guarded("analytics", 20 * 60_000, async () => {
    try {
      const { syncAllWorkspaces } = await import("@/lib/analytics/sync");
      const { workspaces, rowsWritten } = await syncAllWorkspaces();
      if (workspaces > 0) {
        console.log(`[analytics] synced ${rowsWritten} snapshot row(s) across ${workspaces} connected workspace(s)`);
      }
    } catch (e) {
      console.error("[analytics] sync failed:", e instanceof Error ? e.message : e);
    }
    // Social engagement rides the same cadence rather than taking a fifth
    // timer: it's the same job (pull external performance in, feed the spine),
    // and every extra timer is another thing that double-fires the day a second
    // replica appears. Isolated in its own try so a Unipile outage can't stop
    // the GSC/GA4 half from having run.
    // Website connection health (E-ART-16): the read-only /users/me probe for every WordPress connection.
    try {
      const { probeAllWordPress } = await import("@/lib/wp-health");
      const { probed, failing } = await probeAllWordPress();
      if (failing) console.log(`[website] ${failing} of ${probed} WordPress connection(s) not answering`);
    } catch (e) {
      console.error("[website] probe failed:", e instanceof Error ? e.message : e);
    }
    try {
      const { syncAllWorkspacesSocialPerformance } = await import("@/lib/social/performance");
      const { workspaces, rowsWritten } = await syncAllWorkspacesSocialPerformance();
      if (rowsWritten > 0) {
        console.log(`[social-perf] pulled ${rowsWritten} engagement row(s) across ${workspaces} workspace(s)`);
      }
    } catch (e) {
      console.error("[social-perf] sync failed:", e instanceof Error ? e.message : e);
    }
    // Follower counts (2026-12-28): Zernio counts once a day, and syncFollowers asks no more often than that.
    try {
      const { syncAllFollowers } = await import("@/lib/social/followers");
      const { workspaces } = await syncAllFollowers();
      if (workspaces) console.log(`[followers] counts read for ${workspaces} workspace(s)`);
    } catch (e) {
      console.error("[followers] sync failed:", e instanceof Error ? e.message : e);
    }
  });
  setTimeout(analyticsSweep, 5 * 60 * 1000);
  globals.__analyticsTimer = setInterval(analyticsSweep, syncMin * 60 * 1000);
  console.log(`[analytics] sync armed — every ${syncMin} min`);

  // Morning digest — Home's decision queue as one email, per workspace, only
  // when a warn-severity item is waiting (quiet day = no email, on purpose).
  // Fifteen-minute ticks because the send window is judged in each workspace's
  // OWN timezone (digest:hour, default 07:00 local, +3h grace): the sweep
  // itself is timezone-agnostic and almost always no-ops. The once-a-day guard
  // is an audit row written only after a successful send, so a failed delivery
  // retries next tick instead of burning the day.
  const digestMin = Math.max(5, parseInt(process.env.DIGEST_SWEEP_MIN ?? "15", 10) || 15);
  const digestSweep = guarded("digest", 5 * 60_000, async () => {
    const { sweepMorningDigests } = await import("@/lib/digest");
    const { sent } = await sweepMorningDigests();
    if (sent > 0) console.log(`[digest] sent ${sent} digest(s)`);
  });
  setTimeout(digestSweep, 4 * 60 * 1000);
  globals.__digestTimer = setInterval(digestSweep, digestMin * 60 * 1000);
  console.log(`[digest] armed — every ${digestMin} min`);

  // The weekly summary in Slack and Telegram (roadmap step 2b): Monday from 09:00 in each workspace's posting
  // time zone, to the chats that take it; once a week per workspace, recorded only after a chat took it.
  const weeklySweep = guarded("weekly-chats", 5 * 60_000, async () => {
    const { sweepWeeklySummaries } = await import("@/lib/team-chats");
    const { sent } = await sweepWeeklySummaries();
    if (sent > 0) console.log(`[team-chats] sent ${sent} weekly summar${sent === 1 ? "y" : "ies"}`);
  });
  setTimeout(weeklySweep, 6 * 60 * 1000);
  globals.__weeklyChatsTimer = setInterval(weeklySweep, digestMin * 60 * 1000);

  // Scheduled reports (E-MEA-03): each due schedule is claimed (nextAt moved
  // on, compare-and-set) before its email goes, so a tick or a second replica
  // can't send it twice. Same cadence as the digest.
  const reportsSweep = guarded("reports", 5 * 60_000, async () => {
    const { sweepScheduledReports } = await import("@/lib/report-schedules");
    const { sent, skipped } = await sweepScheduledReports();
    if (sent > 0 || skipped > 0) console.log(`[reports] sent ${sent}, skipped ${skipped} late`);
  });
  setTimeout(reportsSweep, 6 * 60 * 1000);
  globals.__reportsTimer = setInterval(reportsSweep, digestMin * 60 * 1000);
  console.log(`[reports] armed — every ${digestMin} min`);

  // Word to a client that something waits for them (2026-12-30): only clients an admin turned it on for. Each item is
  // claimed before the email goes, as a due report is.
  const clientNotices = guarded("client-notices", 4 * 60_000, async () => {
    const { sweepClientNotices } = await import("@/lib/client-notices");
    const { sent } = await sweepClientNotices();
    if (sent > 0) console.log(`[client-notices] emailed ${sent} client(s)`);
  });
  setTimeout(clientNotices, 3 * 60 * 1000);
  globals.__clientNoticesTimer = setInterval(clientNotices, 5 * 60 * 1000);

  // Word to a signed-up workspace before it stops (2026-12-30): nothing until the operator turns it on (Settings →
  // Sign-ups). Each email's row is made before it goes.
  const memberNotices = guarded("member-notices", 10 * 60_000, async () => {
    const { sweepMemberNotices } = await import("@/lib/member-notices");
    const { sent } = await sweepMemberNotices();
    if (sent > 0) console.log(`[member-notices] emailed ${sent} workspace(s)`);
  });
  setTimeout(memberNotices, 4 * 60 * 1000);
  globals.__memberNoticesTimer = setInterval(memberNotices, 15 * 60 * 1000);
}

const WARM_ROUTES = [
  "/inbox", "/research", "/intel", "/ideas", "/ideas/review", "/ideas/topics", "/blog", "/blog/keywords", "/blog/experts",
  "/blog/audit", "/publish", "/distribute", "/studio", "/social/compose", "/social/queue", "/social/sent", "/social/calendar",
  "/social/engage", "/measure", "/reports", "/insights", "/measure/topics", "/social/performance", "/youtube",
  "/assistant", "/setup", "/setup/automation", "/setup/connections", "/admin/api-keys", "/admin/usage", "/help", "/videos",
];

async function warmRoutes(): Promise<void> {
  const base = `http://127.0.0.1:${process.env.PORT ?? 3000}`;
  const started = Date.now();
  let answered = 0;
  for (const route of WARM_ROUTES) {
    // Signed out, every page answers with the sign-in redirect — after loading.
    const res = await fetch(base + route, { redirect: "manual", signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (res && res.status < 500) answered++;
  }
  const up = await import("@/lib/boot-clock").then((m) => m.containerUpLabel()).catch(() => "");
  console.log(`[warm] ${answered} of ${WARM_ROUTES.length} routes answered in ${Math.round((Date.now() - started) / 1000)} s${up ? ` (${up})` : ""}`);
}
