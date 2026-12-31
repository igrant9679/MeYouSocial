import { requireRole } from "@/lib/acl";
import { findSiteFacts } from "@/lib/site-facts-run";

export const dynamic = "force-dynamic";

/** Brand → What makes us different → "Find figures on our website". A route and not a server action: those run one at a time, and Save must not wait behind a minute of reading. */
export async function POST() {
  const { workspace, user } = await requireRole("ADMIN");
  const r = await findSiteFacts(workspace.id, workspace.name, user.id).catch((e) => {
    console.warn(`[site-facts] ${workspace.id}: ${e instanceof Error ? e.message : e}`);
    return { ok: false, line: "The website couldn't be read just now. Try again in a few minutes.", facts: [] };
  });
  return Response.json(r, { headers: { "cache-control": "private, no-store" } });
}
