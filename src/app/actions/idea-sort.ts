"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { choices, decidedSays } from "@/lib/idea-sort";
import { ideas } from "@/lib/idea-words";
import { SORT_PATH } from "@/lib/ideas-review";
import { pressSays } from "@/lib/press-says";

/** Suggest a yes or a no for the waiting ideas. Decides nothing. */
export async function sortIdeasAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const { sortIdeas } = await import("@/lib/idea-sort-run");
  const r = await sortIdeas(workspace.id, user.id, formData.get("again") === "1");
  revalidatePath(SORT_PATH);
  if (!r.ok) pressSays(SORT_PATH, "err", r.reason);
  pressSays(SORT_PATH, "ok", `Read ${ideas(r.read)}: ${r.yes} to approve, ${r.no} to reject, ${r.ask} for you to judge. Nothing is decided until you press the button at the foot.${r.more ? ` ${ideas(r.more)} still to read.` : ""}`);
}

/** Approve and reject what the person chose on the page. */
export async function decideSortedAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const chosen = choices(formData.entries());
  if (![...chosen.values()].some((c) => c !== "leave")) pressSays(SORT_PATH, "err", "Nothing was decided: choose Approve or Reject on at least one idea.");
  const { decideSorted } = await import("@/lib/idea-sort-run");
  const r = await decideSorted(workspace.id, user.id, chosen);
  for (const id of r.channels) revalidatePath(`/channels/${id}`);
  revalidatePath("/ideas", "layout");
  revalidatePath("/blog");
  pressSays(SORT_PATH, "ok", decidedSays(r.yes, r.no, r.left, r.missed));
}

/** Take the person's last press here back. */
export async function undoSortedAction() {
  const { workspace, user } = await requireRole("EDITOR");
  const { undoSorted } = await import("@/lib/idea-sort-run");
  const r = await undoSorted(workspace.id, user.id);
  revalidatePath("/ideas", "layout");
  revalidatePath("/blog");
  if (!r) pressSays(SORT_PATH, "err", "There is nothing to take back any more.");
  pressSays(SORT_PATH, "ok", `${ideas(r.back)} ${r.back === 1 ? "is" : "are"} waiting again.${r.kept ? ` ${ideas(r.kept)} ${r.kept === 1 ? "was" : "were"} changed or made since and ${r.kept === 1 ? "stays" : "stay"} as ${r.kept === 1 ? "it is" : "they are"}.` : ""}`);
}
