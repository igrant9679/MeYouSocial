import { requireRole } from "@/lib/acl";
import { suggestQuestions } from "@/lib/ai-answers-run";

export const dynamic = "force-dynamic";

/** Measure → AI answers → "Suggest questions". A route and not a server action: those run one at a time, and Save must not wait behind it. It keeps nothing. */
export async function POST() {
  const { workspace } = await requireRole("EDITOR");
  return Response.json(await suggestQuestions(workspace.id), { headers: { "cache-control": "private, no-store" } });
}
