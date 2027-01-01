import { requireRole } from "@/lib/acl";
import { draftField } from "@/lib/assist/draft";

export const dynamic = "force-dynamic";

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** A draft that takes a while ("Draft from your website"). A route and not a server action: those run one at a time, and Save must not wait behind it. */
export async function POST(req: Request) {
  const { workspace } = await requireRole("EDITOR");
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const near = b?.siblings && typeof b.siblings === "object" ? Object.entries(b.siblings).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])) : [];
  const r = await draftField(workspace, { field: str(b?.field) ?? "", current: str(b?.current), channelId: str(b?.channelId), guidance: str(b?.guidance), siblings: Object.fromEntries(near) });
  return Response.json(r, { headers: { "cache-control": "private, no-store" } });
}
