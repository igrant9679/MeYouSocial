/**
 * Where a Social posts action may send someone back to: one of the list tabs
 * (Queue, Sent, Drafts, Calendar, Evergreen) with its own filters, Approvals
 * with its open post (2026-12-08), or one post's page (a cuid). Anything else is refused, so a forged `back` can't
 * send anyone off the app.
 *
 * One rule for the per-post buttons on the lists (`listBack` in
 * actions/social.ts) and for the editor, which since 2026-12-04 returns to the
 * list it was opened from instead of always landing on the Calendar — the
 * owner's "I lose my selected posts when I switch between the tabs".
 */
const LIST_BACK = /^\/social\/(queue|sent|drafts|calendar|evergreen|approvals|c[a-z0-9]{20,32})(\?[\w=&%.+-]*)?$/;

/** The path if it is one of the places above, else null. */
export function safeListBack(raw: unknown): string | null {
  return typeof raw === "string" && LIST_BACK.test(raw) ? raw : null;
}

/** That place, as it was, with what the action said: its own query kept, the `ok` / `err` after it. */
export function backWithFlash(back: string, msg: string, kind: "ok" | "err"): string {
  const [path, query] = back.split("?");
  return `${path}?${query ? `${query}&` : ""}${kind}=${encodeURIComponent(msg)}`;
}

const LABELS: Record<string, string> = {
  queue: "Queue",
  sent: "Sent",
  drafts: "Drafts",
  calendar: "Calendar",
  evergreen: "Evergreen",
  approvals: "Approvals",
};

/** What a "back" link to that place says: the tab's name, or "Post". */
export function listBackLabel(path: string): string {
  const seg = path.split("?")[0].split("/")[2] ?? "";
  return LABELS[seg] ?? "Post";
}
