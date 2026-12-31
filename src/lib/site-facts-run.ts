import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { pagesFor } from "@/lib/find-answers";
import { knownPages, ownSite, PAGE_MS, within } from "@/lib/find-answers-run";
import { plain } from "@/lib/find-source";
import { normalizeUrl } from "@/lib/link-inventory";
import type { SiteFact } from "@/lib/site-fact";
import { factsFrom, namesOf, siteFactsLine, type SitePage } from "@/lib/site-facts";

export type SiteFacts = { ok: boolean; line: string; facts: SiteFact[] };

/** Read the company's own pages (never its posts) for the figures it states. Stores nothing: Brand's Save does. No AI is used. */
export async function findSiteFacts(workspaceId: string, company: string, actorId: string | null): Promise<SiteFacts> {
  const no = (line: string): SiteFacts => ({ ok: false, line, facts: [] });
  const { isGloballyPaused } = await import("@/lib/governance");
  if (await isGloballyPaused(workspaceId)) return no("Everything is paused in this workspace, so nothing was read.");
  const home = await ownSite(workspaceId);
  if (!home) return no("Publisher doesn't know your website. Type its address under Post images (Website on the frame) and save, then press this again.");

  const [rows, published, org, facts] = await Promise.all([
    knownPages(workspaceId, home),
    db.blogPost.findMany({ where: { workspaceId, publishedUrl: { not: null } }, select: { publishedUrl: true, body: true } }),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true } }),
    db.brandFact.findMany({ where: { workspaceId }, select: { title: true, detail: true, subject: true } }),
  ]);
  const own = new Set(published.flatMap((p) => normalizeUrl(p.publishedUrl!) ?? []).filter((u) => u !== normalizeUrl(home)));
  // No question to look for: its products, about and customer pages, the shortest addresses first.
  const picked = pagesFor([], rows, own);
  const [{ webRead }, { tidyPost }] = await Promise.all([import("@/lib/reach/web"), import("@/lib/reach")]);
  const reads = await Promise.allSettled(picked.map((p) => within(webRead(workspaceId, p.url, { maxChars: 60_000 }), PAGE_MS)));
  const pages: SitePage[] = reads.flatMap((r, i) => {
    const text = r.status === "fulfilled" ? tidyPost(r.value.item.text) : "";
    return text.length < 100 ? [] : [{ url: picked[i].url, text }];
  });
  const site = new URL(home).hostname.replace(/^www\./, "");
  if (!pages.length) return no(`None of the pages of ${site} could be read. Try again later, or type the figures here.`);
  const onBrand = [org?.description ?? "", ...facts.map((f) => `- ${f.subject ? `${f.subject}: ` : ""}${f.title}${f.detail ? ` ${f.detail}` : ""}`)].join("\n");
  const found = factsFrom(pages, namesOf(company, home), onBrand, plain(published.map((p) => (p.body ?? "").replace(/<[^>]+>/g, " ")).join("\n")));
  await writeAudit({ workspaceId, actorId, action: "brand.site_read", entityType: "workspace", entityId: workspaceId, meta: { pages: pages.length, unread: picked.length - pages.length, offered: found.length } });
  return { ok: true, line: siteFactsLine(site, pages.length, picked.length - pages.length, found.length), facts: found };
}
