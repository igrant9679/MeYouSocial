"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { encryptSecret, decryptSecret, type Encrypted } from "@/lib/blog-crypto";
import { refusedLine, wpTestConnection, type WpCredentials } from "@/lib/wordpress";
import { publishCore } from "@/lib/blog-autopilot";
import { blockingChecks, publishHold } from "@/lib/blog-gates";
import { cantOverrideLine } from "@/lib/articles-view";
import type { WpRefused } from "@/components/WpConnectForm";
import { writeAudit } from "@/lib/governance";
import { DEFAULT_SLUG_RULES, SEO_FIELDS, isSeoPlugin, overridesFromForm, type SeoField } from "@/lib/seo-plugins";

/**
 * WordPress publishing (Spark FR-11 port). The application password is stored
 * AES-256-GCM encrypted and never echoed back to the client. Publishing is an
 * ADMIN act and re-verifies the publish gates server-side; dry-run reports what
 * would be sent without creating anything.
 */

async function credentialsFor(workspaceId: string): Promise<WpCredentials | null> {
  const conn = await db.wordPressConnection.findUnique({ where: { workspaceId } });
  if (!conn) return null;
  try {
    return {
      baseUrl: conn.baseUrl,
      username: conn.username,
      appPassword: decryptSecret(JSON.parse(conn.encAppPassword) as Encrypted),
    };
  } catch {
    return null;
  }
}

/**
 * Save and test. ⚠ A site that doesn't let us in is not saved: every place that asks "is a website connected?" would say
 * yes, and whoever puts the articles up by hand would be told there is nothing for them to do. A refusal comes back with
 * what was typed, less the password.
 */
export async function connectWordPressAction(_: WpRefused | null, formData: FormData): Promise<WpRefused | null> {
  const { workspace } = await requireRole("ADMIN");
  const baseUrl = String(formData.get("baseUrl") ?? "").trim().replace(/\/+$/, "");
  const username = String(formData.get("username") ?? "").trim();
  const appPassword = String(formData.get("appPassword") ?? "").trim();
  const no = (error: string): WpRefused => ({ error, baseUrl, username });
  if (!/^https:\/\//i.test(baseUrl)) return no("Nothing was saved: the site's address has to start with https://, because the password travels with every request.");
  if (!username || !appPassword) return no("Nothing was saved: give the WordPress username and an application password.");

  const test = await wpTestConnection({ baseUrl, username, appPassword });
  // ⚠ A mistyped password used to replace a connection that worked, without a word: the next article then failed.
  const had = await db.wordPressConnection.findUnique({ where: { workspaceId: workspace.id }, select: { status: true, baseUrl: true } });
  if (!test.ok) return no(had ? `Nothing was changed: ${refusedLine(test.detail)} The ${had.status === "connected" ? "" : "stored "}connection to ${had.baseUrl.replace(/^https?:\/\//, "")} stays as it was.` : `Not connected, and nothing was saved: ${refusedLine(test.detail)}`);
  await db.wordPressConnection.upsert({
    where: { workspaceId: workspace.id },
    update: {
      baseUrl,
      username,
      encAppPassword: JSON.stringify(encryptSecret(appPassword)),
      status: "connected",
    },
    create: {
      workspaceId: workspace.id,
      baseUrl,
      username,
      encAppPassword: JSON.stringify(encryptSecret(appPassword)),
      status: "connected",
    },
  });
  // Probed at once: the page showed "Not answering" from the check before this password. It also reads the site's SEO
  // plugin, so How articles land can say so from the first look.
  await (await import("@/lib/wp-health")).probeWordPress(workspace.id);
  revalidatePath("/website");
  redirect(`/website?open=connection&ok=${encodeURIComponent(`Connected to ${baseUrl.replace(/^https?:\/\//, "")} as ${username}.`)}`);
}

/**
 * FR-7/FR-11 publish settings: which SEO plugin the site runs, the meta keys to
 * write, default taxonomy/author, the draft handoff switch, and the one
 * canonical slug rule.
 */
/** Website → Health → Test now (E-ART-16): the same read-only probe the sweep runs. */
export async function testWordPressAction() {
  const { workspace } = await requireRole("ADMIN");
  const { probeWordPress } = await import("@/lib/wp-health");
  const p = await probeWordPress(workspace.id);
  revalidatePath("/website");
  const msg = !p ? "No WordPress connection to test." : p.ok ? `Connected — ${p.detail}.` : `WordPress didn't answer: ${p.detail}`;
  // `ok` / `err`: the names the Website page reads. It said `flash` / `flashErr`, which that page never read, so the
  // answer to Test now was never shown (found 2026-12-10).
  redirect(`/website?${p?.ok ? "ok" : "err"}=${encodeURIComponent(msg)}#health`);
}

export async function savePublishSettingsAction(formData: FormData) {
  const { user, workspace } = await requireRole("ADMIN");
  const conn = await db.wordPressConnection.findUnique({ where: { workspaceId: workspace.id } });
  if (!conn) return;

  const plugin = String(formData.get("seoPlugin") ?? "none");
  const seoPlugin = isSeoPlugin(plugin) ? plugin : "none";

  // Only store keys that differ from the built-in map, so a plugin's defaults
  // keep improving without every workspace pinning an old copy — and a name the
  // form still showed from the plugin chosen before is that plugin's, not kept.
  const posted: Partial<Record<SeoField, string>> = {};
  for (const field of SEO_FIELDS) posted[field] = String(formData.get(`seo_${field}`) ?? "");
  const overrides = overridesFromForm(seoPlugin, { plugin: isSeoPlugin(conn.seoPlugin) ? conn.seoPlugin : "none", overrides: conn.seoFieldMap }, posted);

  const list = (name: string) =>
    JSON.stringify(
      String(formData.get(name) ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 20),
    );

  const maxWords = parseInt(String(formData.get("slugMaxWords") ?? ""), 10);
  const slugRules = JSON.stringify({
    maxWords: Number.isFinite(maxWords) && maxWords >= 1 && maxWords <= 15 ? maxWords : DEFAULT_SLUG_RULES.maxWords,
    stripStopWords: formData.get("slugStripStopWords") === "on",
    prefix: String(formData.get("slugPrefix") ?? "").trim() || null,
  });

  // A theme-relative file path, nothing else — a stray URL or shell-ish string
  // here would ride into every future publish payload.
  const templateRaw = String(formData.get("template") ?? "").trim();
  const template = /^[A-Za-z0-9._/-]{0,100}$/.test(templateRaw) ? templateRaw : "";

  await db.wordPressConnection.update({
    where: { workspaceId: workspace.id },
    data: {
      seoPlugin,
      seoFieldMap: JSON.stringify(overrides),
      defaultCategories: list("defaultCategories"),
      defaultTags: list("defaultTags"),
      defaultAuthor: String(formData.get("defaultAuthor") ?? "").trim() || null,
      publishAsDraft: formData.get("publishAsDraft") === "on",
      slugRules,
      template,
    },
  });
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: "blog.publish_settings_saved",
    entityType: "wordpress_connection",
    meta: { seoPlugin, overrides: Object.keys(overrides) },
  });
  // Look at the site again, so the group says at once whether the plugin chosen is the one it runs.
  const { refreshSeoDetection } = await import("@/lib/wp-health");
  const { seoPluginAdvice } = await import("@/lib/wp-seo-detect");
  const advice = seoPluginAdvice(seoPlugin, await refreshSeoDetection(workspace.id));
  revalidatePath("/website");
  // Said, not silent (2026-12-10): the group stays open and the page reads `ok`.
  const said = advice?.tone === "warn" ? "Saved, but the SEO plugin needs a look (below)." : "Saved. The next article lands this way.";
  redirect(`/website?open=landing&ok=${encodeURIComponent(said)}`);
}

export async function disconnectWordPressAction() {
  const { workspace } = await requireRole("ADMIN");
  await db.wordPressConnection.deleteMany({ where: { workspaceId: workspace.id } });
  revalidatePath("/website");
}

/**
 * Re-push the SEO metadata to an ALREADY-PUBLISHED post — for when the SEO
 * plugin choice (or the meta itself) changed after the article went out.
 * Runs on the SERVER, which matters: site firewalls that block desktop/probe
 * IPs have already accepted publishes from this host. Reads the post back and
 * reports how many fields the site actually stored — WP silently drops keys
 * no plugin registered, so the read-back is the only honest verdict.
 */
export async function pushSeoMetaAction(formData: FormData) {
  const postId = String(formData.get("postId"));
  const { user, workspace } = await requireRole("ADMIN");
  const back = (msg: string, ok = false): never =>
    redirect(`/blog/${postId}?open=going&${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg.slice(0, 300))}`);

  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId: workspace.id }, select: { id: true } });
  if (!post) return;
  // The body is shared with Re-send SEO fields to these N (get found, part A): `lib/live-seo.ts`.
  const { pushSeoFields } = await import("@/lib/live-seo");
  const out = await pushSeoFields(workspace.id, post.id, user.id);
  back(out.message, out.ok);
}

/**
 * Get found, part A: Re-send SEO fields to these N — the live articles whose page shows Google a different title
 * or description from the one Publisher wrote, one after another, each read back from the site and its page read
 * again. ADMIN, like Re-push SEO meta: it changes what live pages tell Google. Only the articles the server itself
 * finds mismatched are sent, whatever the form lists.
 */
export async function resendSeoFieldsAction(formData: FormData) {
  const { user, workspace } = await requireRole("ADMIN");
  const back = (msg: string, ok: boolean): never =>
    redirect(`/website?${ok ? "ok" : "err"}=${encodeURIComponent(msg.slice(0, 300))}#live-seo`);
  const asked = new Set(formData.getAll("postId").map(String));
  const { liveSeoMismatches, pushSeoFields, recheckLivePage } = await import("@/lib/live-seo");
  const { seoChecksOff } = await import("@/lib/live-head");
  const { mismatched } = await liveSeoMismatches(workspace.id);
  const todo = mismatched.filter((m) => asked.has(m.postId)).slice(0, 50);
  if (!todo.length) back("Nothing to send: no listed article still shows Google a different title or description.", false);
  let stored = 0;
  let nowRight = 0;
  const problems: string[] = [];
  for (const m of todo) {
    const out = await pushSeoFields(workspace.id, m.postId, user.id);
    if (out.ok) stored++;
    else problems.push(`“${m.title.slice(0, 50)}”: ${out.message}`);
    const live = await recheckLivePage(workspace.id, m.postId);
    if (live && !live.error && !seoChecksOff(live).length) nowRight++;
  }
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.seo_fields_resent", entityType: "wordpress_connection", meta: { asked: todo.length, stored, nowRight } });
  revalidatePath("/website");
  const n = todo.length;
  const lead = `Sent ${n === 1 ? "one article's" : `${n} articles'`} SEO fields: the site stored ${stored === n ? "all of them" : `${stored} of ${n}`}, and ${nowRight} page${nowRight === 1 ? " now shows" : "s now show"} Google what Publisher wrote.`;
  const cache = nowRight < stored ? " A page cache can keep the old title for a while; the weekly check reads them again." : "";
  back(`${lead}${cache}${problems.length ? ` ${problems.slice(0, 2).join(" ")}` : ""}`, problems.length === 0 && nowRight === n);
}

/**
 * Read the live article page again and check its social tags (E-ART-05) —
 * after fixing the SEO plugin, clearing a page cache, or just to see. Only
 * reads the page; nothing on the site changes.
 */
export async function checkLiveSocialTagsAction(formData: FormData) {
  const postId = String(formData.get("postId"));
  const { workspace } = await requireRole("EDITOR");
  const back = (msg: string, ok = false): never =>
    redirect(`/blog/${postId}?open=going&${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg.slice(0, 300))}`);
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId: workspace.id }, select: { id: true, publishedUrl: true } });
  if (!post) redirect("/blog");
  if (!post.publishedUrl) back("This article isn't live yet — there's no page to read.");
  const conn = await db.wordPressConnection.findUnique({ where: { workspaceId: workspace.id }, select: { id: true } });
  if (!conn) back("No WordPress connection — set one up on Articles → Website.");
  // The same read the weekly check makes: share card, and the title and description Google is shown.
  const { recheckLivePage } = await import("@/lib/live-seo");
  const live = await recheckLivePage(workspace.id, post.id);
  revalidatePath(`/blog/${post.id}`);
  revalidatePath("/website");
  if (!live) back("Couldn't check the live page: the article or the site's connection is gone.");
  if (live!.error) back(`Couldn't check the live page: ${live!.error}`);
  const checks = live!.checks ?? [];
  const off = checks.filter((c) => c.state !== "ok");
  back(off.length ? `Checked the live page: ${off.map((c) => c.tag).join(", ")} ${off.length === 1 ? "needs" : "need"} a look.` : `Checked the live page: ${checks.map((c) => c.tag).join(", ")} are right.`, off.length === 0);
}

/**
 * Get found, part B: ask Google's URL Inspection about this live article now, rather than at the weekly read — after
 * a fix, or to see. Only Google is asked; nothing on the site changes.
 */
export async function askGoogleIndexAction(formData: FormData) {
  const postId = String(formData.get("postId"));
  const { workspace } = await requireRole("EDITOR");
  const back = (msg: string, ok = false): never =>
    redirect(`/blog/${postId}?open=results&${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg.slice(0, 300))}`);
  const { inspectArticle } = await import("@/lib/analytics/url-inspection");
  const { isIndexed } = await import("@/lib/get-found");
  const read = await inspectArticle(workspace.id, postId);
  revalidatePath(`/blog/${postId}`);
  revalidatePath("/measure");
  if (!read) back("This article isn't live, so there's no page to ask Google about.");
  if (read!.error) back(`Google didn't answer: ${read!.error}`);
  const indexed = isIndexed(read);
  back(indexed ? `Google has it indexed${read!.coverage ? ` (“${read!.coverage}”)` : ""}.` : `Google says: ${read!.coverage ?? "not indexed"}.`, indexed === true);
}

export async function publishToWordPressAction(formData: FormData) {
  const postId = String(formData.get("postId"));
  const dryRun = String(formData.get("dryRun")) === "1";
  const { workspace } = await requireRole("ADMIN");

  if (dryRun) {
    // Record the dry-run outcome on the connection status line (no post created).
    const creds = await credentialsFor(workspace.id);
    if (!creds) return;
    const test = await wpTestConnection(creds);
    await db.wordPressConnection.update({
      where: { workspaceId: workspace.id },
      data: { status: test.ok ? "connected" : "error" },
    });
    revalidatePath(`/blog/${postId}`);
    return;
  }

  // What holds it is said: the core refuses without a word (2026-12-13).
  const { readArticleNow } = await import("@/lib/article-brand-read");
  await readArticleNow(workspace.id, postId);
  const hold = await publishHold(workspace.id, postId);
  if (hold?.stops.length) {
    redirect(`/blog/${encodeURIComponent(postId)}?open=going&flashErr=${encodeURIComponent(
      `Not published. ${hold.overridden ? cantOverrideLine(hold.stops) : `It no longer passes: ${hold.stops.map((c) => c.label).join("; ")}.`}`.slice(0, 300),
    )}`);
  }
  // Status check, publish gates, credential decryption, WP call, and audit all
  // live in the shared core (also used by the autopilot scheduler).
  await publishCore(workspace.id, postId);
  revalidatePath(`/blog/${postId}`);
  revalidatePath("/blog");
}

/**
 * E-ART-02: push a live article's edits to its WordPress post — ADMIN, like
 * publishing. Compared first (what would change, against what the site says
 * now); refused when nothing changed or the publish gates hold it; the same
 * send as a refresh, without a trip back through review. The audit row
 * carries what changed.
 */
export async function updateOnWordPressAction(formData: FormData) {
  const postId = String(formData.get("postId") ?? "");
  const { workspace, user } = await requireRole("ADMIN");
  const back = (msg: string, ok: boolean): never => redirect(`/blog/${encodeURIComponent(postId)}/update?${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg)}`);
  const { compareWithLive } = await import("@/lib/wp-update");
  const cmp = await compareWithLive(workspace.id, postId);
  if (!cmp.ok) back(cmp.error, false);
  if (cmp.ok && cmp.unchanged) back("Nothing to update — the site already says exactly this.", false);
  const { readArticleNow } = await import("@/lib/article-brand-read");
  await readArticleNow(workspace.id, postId);
  const blocking = await blockingChecks(workspace.id, postId);
  if (blocking?.length) back(`Held by the publish checks: ${blocking.join("; ")}.`, false);
  const ok = await publishCore(workspace.id, postId, { update: true });
  if (!ok) back("WordPress didn't take the update — see the last publish report in the article's Going out group.", false);
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: "blog.update_pushed",
    entityType: "blog_post",
    entityId: postId,
    meta: cmp.ok ? { added: cmp.stats.added, removed: cmp.stats.removed, blocks: cmp.stats.blocks, title: cmp.title.changed, description: cmp.excerpt.changed, images: cmp.imagesChanged } : {},
  });
  revalidatePath(`/blog/${postId}`);
  redirect(`/blog/${encodeURIComponent(postId)}?flash=${encodeURIComponent("Updated on WordPress — the live post now has these edits, at the same address.")}`);
}
