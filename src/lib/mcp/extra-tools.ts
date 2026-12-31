import { db } from "@/lib/db";
import type { ToolContext } from "@/lib/assistant/tools";

/**
 * Tools only AI apps need (2026-12-12). Elsie has the page in front of her and the company's facts in her prompt; an app
 * outside Publisher has neither, so it can read an article, a script and the brand. All of them only read.
 */

export type ExtraTool = {
  name: string;
  description: string;
  args: Record<string, string>;
  readOnly: true;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<string>;
};

const text = (v: unknown, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const PIECE = 20_000;

/** A long text, a piece at a time, saying where it stopped. */
export function piece(body: string, fromArg: unknown): string {
  const from = Math.min(Math.max(0, Math.floor(Number(fromArg) || 0)), body.length);
  const to = Math.min(from + PIECE, body.length);
  if (from === 0 && to === body.length) return body;
  const n = (v: number) => v.toLocaleString("en-US");
  return `[Characters ${n(from)}–${n(to)} of ${n(body.length)}.${to < body.length ? ` To read on, call this again with from=${to}.` : " That's the end."}]\n\n${body.slice(from, to)}`;
}

/** A picture stored inside the HTML is megabytes of letters; the tag stays, the bytes go. */
export const withoutInlinePictures = (html: string) => html.replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/gi, "(picture)");

export const EXTRA_TOOLS: ExtraTool[] = [
  {
    name: "brand_guide",
    description: "How this company writes and what may be said about it: the company's facts, its tone of voice, its hard rules, what makes it different, its products and services, and the documents its team uploaded. Read it before writing anything in the company's name, and claim nothing about the company that isn't in it.",
    args: {},
    readOnly: true,
    async run(_a, ctx) {
      const { brandContextBlock, motifPromptFor } = await import("@/lib/motifs");
      const [workspace, org, voice, brand] = await Promise.all([
        db.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { name: true } }),
        db.orgProfile.findUnique({ where: { workspaceId: ctx.workspaceId }, select: { description: true, industry: true, audience: true } }),
        motifPromptFor(ctx.workspaceId, {}).catch(() => null),
        brandContextBlock(ctx.workspaceId).catch(() => null),
      ]);
      const company = [
        `Company: ${workspace?.name ?? "unknown"}`,
        org?.industry ? `Industry: ${org.industry}` : "",
        org?.description ? `What it does: ${org.description}` : "",
        org?.audience ? `Audience: ${org.audience}` : "",
      ].filter(Boolean).join("\n");
      const told = [company, voice, brand].filter(Boolean).join("\n\n");
      return org?.description || voice || brand ? told : `${told}\n\nNothing else is written down about this company yet, so ask the person rather than guess. The Brand page is where it is filled in.`;
    },
  },
  {
    name: "read_article",
    description: "One article's text as HTML, with its title, status, search fields and live address. Long ones come about 20,000 characters at a time and say where they stopped. A [NEEDS SOURCE] mark is a claim nobody has sourced yet: never repeat it as fact.",
    args: { articleId: "the article's id (list_articles)", from: "optional: the character to start from, default 0" },
    readOnly: true,
    async run(a, ctx) {
      const p = await db.blogPost.findFirst({
        where: { id: text(a.articleId), workspaceId: ctx.workspaceId },
        select: { id: true, title: true, status: true, body: true, slug: true, metaTitle: true, metaDescription: true, focusKeyword: true, publishedUrl: true, protectedFromRewrite: true, updatedAt: true },
      });
      if (!p) return "no such article (list_articles)";
      const head = [
        `"${p.title}" [${p.status}] ${p.id}`,
        p.focusKeyword ? `Focus keyword: ${p.focusKeyword}` : "",
        p.metaTitle ? `Meta title: ${p.metaTitle}` : "",
        p.metaDescription ? `Meta description: ${p.metaDescription}` : "",
        p.slug ? `Slug: ${p.slug}` : "",
        p.publishedUrl ? `Live at ${p.publishedUrl}` : "",
        p.protectedFromRewrite ? "Protected from rewrites: suggest changes, don't make them." : "",
        `Last changed ${p.updatedAt.toISOString().slice(0, 10)}`,
      ].filter(Boolean).join("\n");
      const body = withoutInlinePictures(p.body ?? "").trim();
      const [bare] = await (await import("@/lib/unsourced")).unsourcedArticles(ctx.workspaceId, p.id);
      const unsourced = bare ? `\nStatements in it with no source, never to be repeated as fact:\n${bare.claims.slice(0, 20).map((c) => `- ${c.slice(0, 240)}`).join("\n")}` : "";
      return `${head}${unsourced}\n\n${body ? piece(body, a.from) : "(no text yet)"}`;
    },
  },
  {
    name: "list_scripts",
    description: "Video scripts with id, status, title, channel and length, the last changed first.",
    args: { channelId: "optional: only this channel (list_channels)", limit: "optional, default 20" },
    readOnly: true,
    async run(a, ctx) {
      const channelId = text(a.channelId);
      const rows = await db.script.findMany({
        where: { channel: { workspaceId: ctx.workspaceId }, ...(channelId ? { channelId } : {}) },
        orderBy: { updatedAt: "desc" },
        take: Math.min(50, Math.max(1, Math.floor(Number(a.limit)) || 20)),
        select: { id: true, title: true, status: true, wordCount: true, updatedAt: true, channel: { select: { name: true } } },
      });
      return rows.length ? rows.map((s) => `${s.id} [${s.status}] "${s.title}" on ${s.channel.name}, ${s.wordCount ? `${s.wordCount} words` : "no words yet"}, changed ${s.updatedAt.toISOString().slice(0, 10)}`).join("\n") : "no scripts yet";
    },
  },
  {
    name: "read_script",
    description: "One video script's words, or its outline while it has none. Long ones come about 20,000 characters at a time and say where they stopped.",
    args: { scriptId: "the script's id (list_scripts)", from: "optional: the character to start from, default 0" },
    readOnly: true,
    async run(a, ctx) {
      const s = await db.script.findFirst({
        where: { id: text(a.scriptId), channel: { workspaceId: ctx.workspaceId } },
        select: { id: true, title: true, status: true, body: true, outline: true, wordCount: true, language: true, channel: { select: { name: true } } },
      });
      if (!s) return "no such script (list_scripts)";
      const head = `"${s.title}" [${s.status}] ${s.id}\nChannel: ${s.channel.name} · language ${s.language} · ${s.wordCount} words`;
      const body = (s.body ?? "").trim();
      if (body) {
        const { claims } = await (await import("@/lib/script-claims-run")).scriptSays(ctx.workspaceId, s.id);
        const open = claims.length ? `\nStatements with no source (nobody at the company has backed them; don't repeat them as facts):\n${claims.slice(0, 20).map((c) => `- ${c}`).join("\n")}` : "";
        return `${head}${open}\n\n${piece(body, a.from)}`;
      }
      return s.outline ? `${head}\n\nNo words yet. Its outline:\n${piece(s.outline, a.from)}` : `${head}\n\n(no words and no outline yet)`;
    },
  },
];
