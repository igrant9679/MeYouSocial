import { requireRole } from "@/lib/acl";
import { offerLeads } from "@/lib/social/lead-to-data";

export const dynamic = "force-dynamic";

/** Where posts lead → "Suggest pages from our website". A route and not a server action: those run one at a time, and Save must not wait behind it. It changes nothing. */
export async function POST() {
  const { workspace } = await requireRole("ADMIN");
  const r = await offerLeads(workspace.id).catch((e) => {
    console.warn(`[lead-pages] ${workspace.id}: ${e instanceof Error ? e.message : e}`);
    return null;
  });
  return Response.json(r, { headers: { "cache-control": "private, no-store" } });
}
