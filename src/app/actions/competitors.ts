"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { youtubeConfigured, youtubeFor } from "@/lib/youtube";
import { indexIntelChannel } from "@/lib/intel-index";
import { readJson, writeJson } from "@/lib/db/json";
import { competitorsPath, competitorsReturn } from "@/lib/competitors-list";

/**
 * Where a Competitors form lands, with its sentence. `back` is the address the
 * form was sent from, honoured only when it is this channel's Competitors page
 * (`competitorsReturn`); anything else is the bare page, as it always was.
 * `redirect` throws, so nothing after a call to this runs.
 */
function land(formData: FormData, channelId: string, kind: "flash" | "flashErr", msg: string, extra: { again?: string | null } = {}): never {
  redirect(
    competitorsReturn(formData.get("back"), channelId, kind, msg, extra)
      ?? `${competitorsPath(channelId)}?${kind}=${encodeURIComponent(msg)}`,
  );
}

/**
 * Look a channel up, and say so when YouTube REFUSES (a spent allowance is a
 * 403 that throws): a refusal used to surface as the app's error page. Only
 * the status is kept; the provider's message names a path and nothing else.
 */
async function lookUp(workspaceId: string, ref: string) {
  try {
    return { found: await youtubeFor(workspaceId).findChannel(ref), refused: "" };
  } catch (e) {
    return { found: null, refused: (e instanceof Error ? e.message : "").match(/HTTP \d{3}/)?.[0] ?? "no answer" };
  }
}
const REFUSED = (status: string) => `YouTube refused the request (${status}). If the day's allowance is spent it works again tomorrow; otherwise the YouTube key under Settings → Keys needs a look.`;

/**
 * Track a competitor.
 *
 * Accepts either a handle/URL to resolve, or an already-resolved `youtubeId`
 * from the search results — the latter avoids a second lookup and, more
 * importantly, avoids re-resolving a name through `search`, which returns a
 * best guess and can land on a different channel than the one clicked.
 *
 * Since 2026-12-05 it also READS the channel into Intel (its figures and its
 * latest uploads), so the Competitors table has something measured to show and
 * the weekly re-read keeps it fresh. ⚠ Only with a real YouTube key
 * (`youtubeConfigured`): the mock must never store invented figures as measured
 * ones. A channel Intel already holds is not read again here. A read that fails
 * never undoes the tracking — the sentence says which of the two happened.
 */
export async function addCompetitorAction(formData: FormData) {
  const channelId = String(formData.get("channelId"));
  const handle = String(formData.get("handle") ?? "").trim();
  const youtubeId = String(formData.get("youtubeId") ?? "").trim();

  if (!handle && !youtubeId) return;
  const { workspace } = await requireRole("EDITOR");
  const channel = await db.channel.findFirst({ where: { id: channelId, workspaceId: workspace.id } });
  if (!channel) return;

  // ⚠ Was `if (!found) return;` — a typo'd handle did nothing at all, with no
  // message and no change on screen. Silence is the worst answer to "why didn't
  // that work"; every branch below says something.
  const { found, refused } = await lookUp(workspace.id, youtubeId || handle);
  if (refused) land(formData, channelId, "flashErr", REFUSED(refused));
  if (!found) {
    // With no key the provider answers "nothing" to everything: say that, not that YouTube has no such channel.
    land(
      formData,
      channelId,
      "flashErr",
      (await youtubeConfigured(workspace.id))
        ? `YouTube has no channel matching “${youtubeId || handle}”. Try the @handle exactly as YouTube shows it, or search by name.`
        : "Publisher has no YouTube key it can use for this workspace, so it can't look a channel up. The key is set under Settings → Keys.",
    );
  }

  // Tracking the same channel twice used to be possible — `create`, no guard —
  // and duplicates then double-count in every competitor aggregate.
  const existing = await db.competitor.findFirst({ where: { channelId, youtubeId: found.id } });
  if (existing) {
    land(formData, channelId, "flashErr", `${found.name} is already tracked.`);
  }

  await db.competitor.create({
    data: {
      channelId,
      youtubeHandle: found.handle ?? (handle || null),
      youtubeId: found.id,
      metricsSnapshot: writeJson({ subs: found.subscribers, views: found.totalViews, name: found.name, thumb: found.thumbnailUrl ?? undefined }),
    },
  });

  // The read. Guarded on its own: the channel is tracked whatever happens here.
  let read: "done" | "held" | "failed" | "skipped" = "skipped";
  if (await youtubeConfigured(workspace.id)) {
    const held = await db.intelChannel.findFirst({ where: { workspaceId: workspace.id, youtubeId: found.id }, select: { id: true } });
    if (held) read = "held";
    else {
      try {
        await indexIntelChannel(workspace.id, found);
        read = "done";
      } catch (e) {
        console.warn(`[competitors] tracked ${found.name} (${found.id}) but could not read it into Intel:`, e instanceof Error ? e.message : e);
        read = "failed";
      }
    }
  }
  revalidatePath(competitorsPath(channelId));
  const who = `${found.name}${found.handle ? ` (${found.handle})` : ""}`;
  land(
    formData,
    channelId,
    "flash",
    read === "done" ? `Now tracking ${who}. Its figures and latest uploads were read just now.`
      : read === "failed" ? `Now tracking ${who}. Its uploads could not be read just now: press Read its uploads on its row to try again.`
        : `Now tracking ${who}.`,
  );
}

/**
 * Stop tracking a channel. What Intel read about it stays (it is the
 * workspace's, and other channels may track it too).
 *
 * With `back` from the Competitors page it says what was removed and carries
 * the channel's id in `again`, which the page turns into "Track it again".
 * Without one it only refreshes the page, as before.
 */
export async function removeCompetitorAction(formData: FormData) {
  const id = String(formData.get("id"));
  const channelId = String(formData.get("channelId"));
  const { workspace } = await requireRole("EDITOR");
  const row = await db.competitor.findFirst({
    where: { id, channel: { workspaceId: workspace.id } },
    select: { youtubeId: true, youtubeHandle: true, metricsSnapshot: true },
  });
  await db.competitor.deleteMany({
    where: { id, channel: { workspaceId: workspace.id } },
  });
  revalidatePath(competitorsPath(channelId));
  if (!row) return;
  // The name the table showed: Intel's when it has read the channel, else the one stored on the day it was tracked.
  const held = row.youtubeId
    ? await db.intelChannel.findFirst({ where: { workspaceId: workspace.id, youtubeId: row.youtubeId }, select: { name: true } })
    : null;
  const name = held?.name ?? readJson<{ name?: string }>(row.metricsSnapshot, {}).name ?? row.youtubeHandle ?? "that channel";
  const to = competitorsReturn(formData.get("back"), channelId, "flash", `Stopped tracking ${name}.`, { again: row.youtubeId });
  if (to) redirect(to);
}

/**
 * Read one tracked channel into Intel now: its figures and its latest uploads,
 * which is what fills its row in the Competitors table. For a channel tracked
 * before tracking read anything, or whose read failed. About four quota units.
 *
 * ⚠ Refuses without a real YouTube key: the mock would store invented figures
 * as measured ones, and with no key the attempt could only fail.
 */
export async function readCompetitorAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const channelId = String(formData.get("channelId") ?? "");
  const { workspace } = await requireRole("EDITOR");
  const row = await db.competitor.findFirst({
    where: { id, channelId, channel: { workspaceId: workspace.id } },
    select: { youtubeId: true, youtubeHandle: true },
  });
  if (!row) return;
  const ref = row.youtubeId ?? row.youtubeHandle;
  if (!ref) {
    land(formData, channelId, "flashErr", "This row has no YouTube channel behind it, so there is nothing to read. Remove it and track the channel again.");
  }
  if (!(await youtubeConfigured(workspace.id))) {
    land(formData, channelId, "flashErr", "Publisher has no YouTube key it can use for this workspace, so the channel can't be read. The key is set under Settings → Keys.");
  }
  const { found: source, refused } = await lookUp(workspace.id, ref);
  if (refused) land(formData, channelId, "flashErr", REFUSED(refused));
  if (!source) {
    land(formData, channelId, "flashErr", "YouTube didn't answer for this channel. Check the YouTube key under Settings → Keys, or try again later.");
  }
  let failed = "";
  try {
    await indexIntelChannel(workspace.id, source);
  } catch (e) {
    failed = e instanceof Error ? e.message : String(e);
    console.warn(`[competitors] could not read ${source.name} (${source.id}) into Intel:`, failed);
  }
  revalidatePath(competitorsPath(channelId));
  if (failed) land(formData, channelId, "flashErr", `${source.name} could not be read just now. Nothing was changed; try again in a minute.`);
  land(formData, channelId, "flash", `Read ${source.name} from YouTube just now: its figures and its latest uploads.`);
}
