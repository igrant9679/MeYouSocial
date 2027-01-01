import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { addSiteIdeas } from "@/lib/site-posts-run";

export const dynamic = "force-dynamic";

/** The ideas a person ticked, approved and in line to be written. */
export async function POST(req: Request) {
  const { workspace, user } = await requireRole("EDITOR");
  const b = (await req.json().catch(() => null)) as { ideas?: unknown } | null;
  const r = await addSiteIdeas(workspace.id, b?.ideas, user.id);
  if (r.added) { revalidatePath("/ideas", "layout"); revalidatePath("/inbox"); }
  return Response.json(r, { headers: { "cache-control": "private, no-store" } });
}
