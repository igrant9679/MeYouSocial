import { db } from "@/lib/db";
import type { IdeaFormat } from "@/lib/ideas-board";
import { cellTuning, ideaYield, type YieldRow } from "@/lib/idea-yield";

/**
 * Ideation per Topic, per format ("Topics as the spine", 2026-09-21).
 *
 * Before this, discovery ran workspace-wide: "top up when fewer than three
 * ideas are open" — so one busy Topic starved the rest, and an unfocused run
 * stamped no Topic at all (0 of 14 discovered ideas carried one on either
 * tenant). Now the unit of work is a CELL — one Topic × one format — and the
 * engine fills the emptiest cells first. Every idea a cell produces carries
 * its Topic, which is the invariant the board, the badge and Measure rely on.
 *
 * Bounded on purpose: `maxCells` per call, because each cell is one paid
 * generation and a workspace with eight Topics and three formats could
 * otherwise spend the whole daily budget in one sweep. The sweep rotates —
 * the emptiest cells are different next time, because this time filled them.
 *
 * ⚠ `ceiling` is the guard for a PERSON's run (the board's button, the
 * assistant). The sweep has a floor (fill below 2) and so never over-fills;
 * a button has no floor, and on 2026-10-15 four presses in forty minutes put
 * 48 ideas onto a board that already had 44 open — none of them approved.
 * A cell at or above the ceiling is skipped and named, so the person is told
 * to approve or reject before discovering more.
 *
 * Formats actually generated here: article (blog-autopilot.discoverIdeasCore)
 * and social (social/ideation.discoverSocialIdeasCore). Video ideas stay a
 * background job per channel (onboarding.ideas) and are tagged by keyword
 * match at birth (lib/topic-match.ts), not planned here.
 */

export type IdeationCell = { topicId: string; topicName: string; format: IdeaFormat; open: number; priority: number };

/** Ideas one cell's run asks for before its approval rate tunes it (lib/idea-yield.ts). */
export const PER_CELL = 4;

/** Open ideas per Topic above which a person's Discover is refused. */
export const MANUAL_CEILING = 12;

/** Every Topic × format with its open (discovered + approved) count, emptiest first. */
export async function ideationCells(workspaceId: string, formats: IdeaFormat[]): Promise<IdeationCell[]> {
  const topics = await db.topic.findMany({
    where: { workspaceId, status: "active" },
    orderBy: [{ priority: "desc" }, { name: "asc" }],
    select: { id: true, name: true, priority: true },
  });
  if (topics.length === 0) return [];
  const [a, s] = await Promise.all([
    formats.includes("article")
      ? db.blogIdea.groupBy({ by: ["topicId"], where: { workspaceId, status: { in: ["discovered", "approved"] }, topicId: { not: null } }, _count: { _all: true } })
      : Promise.resolve([]),
    formats.includes("social")
      ? db.socialIdea.groupBy({ by: ["topicId"], where: { workspaceId, status: { in: ["discovered", "approved"] }, topicId: { not: null } }, _count: { _all: true } })
      : Promise.resolve([]),
  ]);
  const openA = new Map(a.map((r) => [r.topicId, r._count._all]));
  const openS = new Map(s.map((r) => [r.topicId, r._count._all]));
  const cells: IdeationCell[] = [];
  for (const t of topics) {
    const priority = Math.max(0, t.priority);
    if (formats.includes("article")) cells.push({ topicId: t.id, topicName: t.name, format: "article", open: openA.get(t.id) ?? 0, priority });
    if (formats.includes("social")) cells.push({ topicId: t.id, topicName: t.name, format: "social", open: openS.get(t.id) ?? 0, priority });
  }
  // Emptiest first, weighted by the Topic's priority (E-IDE-08): open ideas
  // count for less on a higher-priority Topic, so it's filled sooner and
  // deeper — priority 2 holds three ideas for every one priority 0 holds.
  // Ties keep the priority order the query gave.
  return cells.sort((x, y) => x.open / (1 + x.priority) - y.open / (1 + y.priority));
}

export type IdeationRun = {
  created: number;
  /** Each cell run: `asked` is the count its approval rate tuned it to (E-IDE-19), `tuning` says why. */
  cells: Array<IdeationCell & { created: number; asked: number; tuning: string }>;
  untargeted: boolean;
  /** Cells a person's ceiling refused, so the message can name them. */
  skipped: IdeationCell[];
  /** Every eligible cell was at or above the ceiling — nothing ran. */
  saturated: boolean;
};

/**
 * Fill the emptiest cells. `floor` is the open count a cell must be BELOW to
 * be worth filling (the sweep's "low" — per Topic, per format); pass
 * Infinity to fill regardless. `ceiling` refuses cells at or above it (a
 * person's run). With no active Topics at all, falls back to one untargeted
 * run, as before, and says so.
 */
export async function runIdeation(
  workspaceId: string,
  opts: { formats: IdeaFormat[]; maxCells?: number; floor?: number; ceiling?: number; perCell?: number; topicId?: string | null; actorId?: string | null },
): Promise<IdeationRun> {
  const maxCells = opts.maxCells ?? 4;
  const floor = opts.floor ?? Infinity;
  const ceiling = opts.ceiling ?? Infinity;
  const actorId = opts.actorId ?? null;
  const { discoverIdeasCore } = await import("@/lib/blog-autopilot");
  const { discoverSocialIdeasCore } = await import("@/lib/social/ideation");

  let cells = await ideationCells(workspaceId, opts.formats);
  if (opts.topicId) cells = cells.filter((c) => c.topicId === opts.topicId);
  // The sweep leaves a cell alone for a day after a run that kept nothing; a person's own press always runs.
  const dry = actorId ? new Set<string>() : await (await import("@/lib/idea-tries-run")).dryCells(workspaceId);
  const run: IdeationRun = { created: 0, cells: [], untargeted: false, skipped: [], saturated: false };

  if (cells.length === 0) {
    // No Topics: the old workspace-wide run, untagged. The board's empty
    // state names the fix (add a Topic).
    run.untargeted = true;
    if (opts.formats.includes("article") && !dry.has("article:none")) run.created += await discoverIdeasCore(workspaceId, null, opts.perCell ?? 6, actorId);
    return run;
  }

  const eligible = cells.filter((c) => c.open < floor && !dry.has(`${c.format}:${c.topicId}`));
  run.skipped = eligible.filter((c) => c.open >= ceiling);
  const todo = eligible.filter((c) => c.open < ceiling).slice(0, maxCells);
  run.saturated = eligible.length > 0 && todo.length === 0;

  // How many each cell asks for follows how its discovered ideas have fared
  // (E-IDE-19, lib/idea-yield.ts): bounded, and the base count until a Topic
  // has enough decisions to judge by.
  const base = opts.perCell ?? PER_CELL;
  const yields = todo.length ? await ideaYield(workspaceId).catch(() => [] as YieldRow[]) : [];
  for (const cell of todo) {
    const tune = cellTuning(yields, cell.topicId, cell.format, base);
    const created =
      cell.format === "article"
        ? await discoverIdeasCore(workspaceId, cell.topicId, tune.count, actorId)
        : cell.format === "social"
          ? await discoverSocialIdeasCore(workspaceId, cell.topicId, tune.count, actorId)
          : 0;
    run.cells.push({ ...cell, created, asked: tune.count, tuning: tune.reason });
    run.created += created;
  }
  return run;
}
