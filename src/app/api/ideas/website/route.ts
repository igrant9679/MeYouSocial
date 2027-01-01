import { requireRole } from "@/lib/acl";
import { sitePages, suggestFromPages } from "@/lib/site-posts-run";

export const dynamic = "force-dynamic";

const json = (body: unknown) => Response.json(body, { headers: { "cache-control": "private, no-store" } });

/** The company's own pages to make posts from. A route: a slow sitemap takes twenty seconds, and the page shouldn't wait for it. */
export async function GET() {
  const { workspace } = await requireRole("EDITOR");
  const r = await sitePages(workspace.id).catch((e) => { console.warn(`[site-posts] ${workspace.id}: ${e instanceof Error ? e.message : e}`); return null; });
  return json(r ?? { problem: "Your website couldn't be read just now. Try again in a few minutes." });
}

/** "Suggest posts": one AI call, nothing stored. */
export async function POST(req: Request) {
  const { workspace, user } = await requireRole("EDITOR");
  const b = (await req.json().catch(() => null)) as { urls?: unknown } | null;
  const urls = (Array.isArray(b?.urls) ? b.urls : []).filter((u): u is string => typeof u === "string").slice(0, 20);
  const r = await suggestFromPages(workspace.id, urls, user.id).catch((e) => {
    console.warn(`[site-posts] ${workspace.id}: ${e instanceof Error ? e.message : e}`);
    return { ok: false, line: "That didn't work just now. Nothing was suggested; try again in a few minutes.", offers: [] };
  });
  return json(r);
}
