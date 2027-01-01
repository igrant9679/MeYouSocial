import type { PreviewPost } from "@/components/PostPreview";
import { isNamed } from "@/lib/ai-answers";
import { db } from "@/lib/db";
import { notResting } from "@/lib/idea-tries-run";
import { stop } from "@/lib/sentence";
import { aboutUs, inTurn, readAbout } from "@/lib/social/about-us";
import { ownNames, shareFor } from "@/lib/social/about-us-data";
import { composePost, IDEA_INCLUDE } from "@/lib/social/drafting";
import { FULLER_NETWORKS, fullerLine } from "@/lib/social/fuller";
import { SOCIAL_LINE, SOCIAL_ORDER } from "@/lib/social/idea-order";
import { NO_LEAD } from "@/lib/social/lead-to";
import { readLeadForm } from "@/lib/social/lead-to-data";
import { turnLine, type ChoicesForm } from "@/lib/social/post-choices";
import { previewPostsFor } from "@/lib/social/post-preview-data";
import type { CrawlDeps } from "@/lib/site-audit/crawl";

/**
 * One example of the engine's post with choices nobody has saved yet (lib/social/post-choices.ts). The engine's own writer writes
 * it, with every check. ⚠ Nothing is stored: no post, no setting, and the idea stays where it was.
 */

export type ExampleIdea = { id: string; title: string };
/** Where the ideas on offer come from: the engine's line, those still waiting for a yes, the ones already posted, or the ones that gave no usable post and rest. */
export type ExampleFrom = "line" | "waiting" | "posted" | "resting" | "none";

const SHOWN = 15;
const WRITTEN = { status: "drafted", socialPostId: { not: null }, source: { not: "share" } } as const;

/** The ideas an example can be written from, in the engine's order. */
export async function exampleIdeas(workspaceId: string): Promise<{ from: ExampleFrom; ideas: (ExampleIdea & { about: string })[] }> {
  const pick = { id: true, hook: true, angle: true } as const;
  const shown = (from: ExampleFrom, rows: { id: string; hook: string; angle: string | null }[]) => ({ from, ideas: rows.map((i) => ({ id: i.id, title: i.hook, about: `${i.hook}\n${i.angle ?? ""}` })) });
  const line = await db.socialIdea.findMany({ where: { workspaceId, ...SOCIAL_LINE }, orderBy: SOCIAL_ORDER, take: 100, select: pick });
  // As the engine does: one that gave no usable post rests first (lib/idea-tries.ts).
  const ready = await notResting(workspaceId, line, (i) => ({ id: i.id, title: i.hook, why: i.angle }));
  if (ready.length) return shown("line", ready);
  const waiting = await db.socialIdea.findMany({ where: { workspaceId, ...SOCIAL_LINE, status: "discovered" }, orderBy: [{ priority: "desc" }, { createdAt: "desc" }], take: 100, select: pick });
  if (waiting.length) return shown("waiting", waiting);
  const posted = await db.socialIdea.findMany({ where: { workspaceId, ...WRITTEN }, orderBy: { updatedAt: "desc" }, take: SHOWN, select: pick });
  if (posted.length) return shown("posted", posted);
  return line.length ? shown("resting", line) : { from: "none", ideas: [] };
}
/** For the page's list: no longer than a list somebody reads. */
export const offered = (ideas: ExampleIdea[]): ExampleIdea[] => ideas.slice(0, SHOWN).map(({ id, title }) => ({ id, title }));

export type Example =
  | { ok: true; idea: string; posts: PreviewPost[]; turn: string; notes: string[] }
  | { ok: false; message: string };

/** Write one. `ideaId` null = the one the engine would take next with these choices. */
export async function examplePost(workspaceId: string, form: ChoicesForm, ideaId: string | null, deps?: CrawlDeps): Promise<Example> {
  // With the link off its pages aren't used, so none is opened or checked.
  const lead = form.lead.on ? await readLeadForm(workspaceId, form.lead, deps) : { ok: true as const, to: NO_LEAD };
  if (!lead.ok) return { ok: false, message: lead.message.replace(" Nothing was changed.", "") };
  const about = readAbout(JSON.stringify({ every: form.every, also: form.also }));
  const choices = { about, lead: lead.to, fuller: form.fuller };

  let id = ideaId;
  if (!id) {
    const [{ ideas }, share] = await Promise.all([exampleIdeas(workspaceId), shareFor(workspaceId, about)]);
    id = (share ? inTurn(ideas, (i) => aboutUs(i.about, share.own), share.recent, share.every) : ideas)[0]?.id ?? null;
  }
  const idea = id ? await db.socialIdea.findFirst({ where: { id, workspaceId, status: { in: ["approved", "discovered", "drafted"] } }, include: IDEA_INCLUDE }) : null;
  if (!idea) return { ok: false, message: ideaId ? "That idea isn't there any more. Pick another one." : "There is no idea for a post yet to write an example from." };
  const was = idea.socialPostId ? await db.socialPost.findFirst({ where: { id: idea.socialPostId, workspaceId }, select: { text: true } }) : null;

  const made = await composePost(workspaceId, idea, { actorId: null, role: null }, { choices, insteadOf: was?.text });
  if (!made.ok) return { ok: false, message: "unusable" in made && made.unusable ? `${made.unusable} The engine wouldn't use it either. Try again, or pick another idea.` : made.message };

  const targets = made.legs.map((l) => ({ text: null, firstComment: null, ...l, mediaKeys: null, subFormat: null }));
  const post = { workspaceId, text: made.text, mediaKeys: "[]", firstComment: null, linkToFirstComment: false, campaign: made.campaign, targets };
  const [posts, own] = await Promise.all([previewPostsFor(post), ownNames(workspaceId, about)]);
  const said = [made.text, ...targets.flatMap((t) => t.text ?? [])].join("\n");
  const names = own.names.filter((n) => isNamed(said, { names: [n], hosts: [] }));
  const here = new Set(targets.map((t) => t.provider.toLowerCase()));
  const longer = FULLER_NETWORKS.filter((n) => form.fuller.includes(n) && here.has(n));
  const breaks = made.check?.breaks ?? [];
  return {
    ok: true, idea: idea.hook, posts, turn: turnLine(about.every, names),
    notes: [
      ...breaks.map((b) => `It breaks one of your own rules, so the engine would keep it on Approvals for you: ${b.why || b.rule}${stop(b.why || b.rule)}`),
      longer.length && !made.fullerWritten ? `The longer text didn't pass its checks this time, so ${fullerLine(longer)} would get the short one.` : "",
    ].filter(Boolean),
  };
}
