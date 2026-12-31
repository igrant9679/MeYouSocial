import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { networkFor } from "@/lib/social/networks";
import { formatLabel, readTargetOptions, supportsFirstComment } from "@/lib/social/platform-options";
import { videosAmong } from "@/lib/social/validate";
import { extrasLines, legFiles } from "@/lib/social/post-extras";
import { wordsOf } from "@/lib/social/picture-words-data";
import { clientVersions, type ClientExtra } from "@/lib/social/client-media";
import type { OpenShare } from "@/lib/share-links";

/**
 * The one held post a client's approval link names, as each account will get it — null when the link is another kind or
 * the post isn't waiting any more. The page (`/a/<token>`) and the file route (`/api/client-media/<token>/<n>`) both read
 * it here, so the route serves exactly what the page lists.
 *
 * ⚠ A leg's words are read as `lib/social/publish.ts` reads them (its own, else the post's; a first comment only where
 * the network takes one). A new field that people will read is added here too, or a client approves it unseen. Shown as
 * written: tracking tags on links, and links moved to the first comment, change no words.
 */
export async function clientPost(share: OpenShare | null) {
  if (!share || share.kind !== "post-approval") return null;
  const post = await db.socialPost.findFirst({
    where: { id: share.targetKey, workspaceId: share.workspaceId },
    select: {
      text: true, mediaKeys: true, firstComment: true, scheduledAt: true, approval: true,
      targets: { select: { provider: true, accountName: true, text: true, mediaKeys: true, firstComment: true, subFormat: true, options: true }, orderBy: { id: "asc" } },
    },
  });
  if (!post || post.approval !== "pending") return null;
  const keysOf = (raw: string | null) => {
    const keys = raw ? readJson<unknown>(raw, []) : [];
    return Array.isArray(keys) ? keys.filter((k): k is string => typeof k === "string") : [];
  };
  const extra = (label: string, value: string | null | undefined): ClientExtra[] => (value?.trim() ? [{ label, value: value.trim() }] : []);

  const legs = post.targets.map((t) => {
    const o = readTargetOptions(t.options);
    const format = formatLabel(t.provider, t.subFormat, t.options);
    return {
      name: `${networkFor(t.provider)?.label ?? t.provider}${t.accountName ? ` (${t.accountName})` : ""}${format ? ` · ${format}` : ""}`,
      text: t.text,
      files: legFiles(o, keysOf(t.mediaKeys)),
      bare: Boolean(o.poll),
      extras: [
        // A Facebook title is sent only with a Reel.
        ...extra("Title", o.youtube?.title || o.pinterest?.title || (t.subFormat === "reel" ? o.facebook?.title : "")),
        ...extra("Pin link", o.pinterest?.link),
        ...extrasLines(t.provider, o, t.text ?? post.text),
        ...extra("First comment", supportsFirstComment(t.provider, t.subFormat) ? t.firstComment ?? post.firstComment : null),
      ],
    };
  });
  const base = keysOf(post.mediaKeys);
  const files = [...base, ...legs.flatMap((l) => l.files)];
  const [known, words] = await Promise.all([videosAmong(share.workspaceId, files), wordsOf(share.workspaceId, files)]);
  const pdfs = new Set(post.targets.flatMap((t) => readTargetOptions(t.options).document?.key ?? []));
  const shown = clientVersions({ text: post.text, files: base, extras: extra("First comment", post.firstComment) }, legs, (k) => k in known);
  return { scheduledAt: post.scheduledAt, versions: shown.versions, files: shown.files.map((f) => ({ ...f, pdf: pdfs.has(f.key), words: words.get(f.key) ?? null })) };
}
