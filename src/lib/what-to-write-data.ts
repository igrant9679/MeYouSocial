import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { getSearchDataProvider, searchDataVendorLabel } from "@/lib/search-data";
import { keywordCountry } from "@/lib/keyword-volumes";
import {
  LOOKUPS_KEY,
  LOOKUP_CAP_KEY,
  addLookups,
  capReachedLine,
  lookupsLeft,
  parseCaps,
  parseQuestions,
  parseUsage,
  questionsDue,
  questionsForOutline,
  type LookupCaps,
  type LookupKind,
  type LookupUsage,
} from "@/lib/what-to-write";

// Get found, part E (2026-12-20): the reads and writes behind `lib/what-to-write.ts`. Lives in lib, not an action
// file, because these take a workspaceId: they run only behind the actions' role checks.

/**
 * This month's counts and the caps, read straight from the rows: `getSetting` keeps a value 30 s and answers "" when the
 * database fails, and to a spending cap "" would mean "nothing used yet". Here a failed read throws.
 */
export async function readLookups(workspaceId: string, now = new Date()): Promise<{ usage: LookupUsage; caps: LookupCaps; raw: string | null }> {
  const rows = await db.workspaceSetting.findMany({ where: { workspaceId, key: { in: [LOOKUPS_KEY, LOOKUP_CAP_KEY] } }, select: { key: true, value: true } });
  const raw = rows.find((r) => r.key === LOOKUPS_KEY)?.value ?? null;
  return { usage: parseUsage(raw, now), caps: parseCaps(rows.find((r) => r.key === LOOKUP_CAP_KEY)?.value), raw };
}

/**
 * Take up to `want` lookups off the month's cap BEFORE the provider is called (it charges whatever it finds), and say
 * how many were granted. The count is written only over the value it was read from, so two presses at once can't both
 * take the last one. Written here and not with `setWorkspaceSetting`: a counter is not a dial somebody changed.
 */
export async function reserveLookups(workspaceId: string, kind: LookupKind, want: number, now = new Date()): Promise<{ granted: number; caps: LookupCaps }> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const { usage, caps, raw } = await readLookups(workspaceId, now);
    const granted = Math.min(want, lookupsLeft(usage, caps, kind));
    if (granted < 1) return { granted: 0, caps };
    const value = JSON.stringify(addLookups(usage, kind, granted));
    if (raw == null) {
      const made = await db.workspaceSetting.createMany({ data: [{ workspaceId, key: LOOKUPS_KEY, value }], skipDuplicates: true });
      if (made.count === 1) return { granted, caps };
    } else {
      const wrote = await db.workspaceSetting.updateMany({ where: { workspaceId, key: LOOKUPS_KEY, value: raw }, data: { value } });
      if (wrote.count === 1) return { granted, caps };
    }
  }
  throw new Error("Several lookups were asked for at the same moment, so this one was not sent. Try again.");
}

/** The questions kept for a focus keyword, for the outline writer; none when the keyword isn't tracked or has none. */
export async function askedQuestionsFor(workspaceId: string, focusKeyword: string | null | undefined): Promise<string[]> {
  const phrase = focusKeyword?.split(",")[0]?.trim().toLowerCase();
  if (!phrase) return [];
  const kw = await db.keyword.findFirst({
    where: { workspaceId, phrase: { equals: phrase, mode: "insensitive" } },
    select: { questions: true },
  }).catch(() => null);
  return questionsForOutline(parseQuestions(kw?.questions));
}

export type QuestionsResult =
  | { ok: true; count: number; vendor: string; fresh: boolean }
  | { ok: false; reason: string };

/**
 * Fetch the "People also ask" questions for one keyword and keep them on it. A list fetched within
 * QUESTIONS_FRESH_DAYS is kept unless `force`; every real fetch counts one lookup against the month's cap.
 */
export async function fetchQuestions(workspaceId: string, keywordId: string, opts: { force?: boolean } = {}): Promise<QuestionsResult> {
  const kw = await db.keyword.findFirst({ where: { id: keywordId, workspaceId }, select: { id: true, phrase: true, questions: true, questionsAt: true } });
  if (!kw) return { ok: false, reason: "That keyword isn't in this workspace." };
  const now = new Date();
  if (!opts.force && !questionsDue(kw.questionsAt, now)) {
    return { ok: true, count: parseQuestions(kw.questions).length, vendor: "", fresh: false };
  }
  const provider = await getSearchDataProvider(workspaceId);
  if (!provider) return { ok: false, reason: "No search-data provider is connected. An admin adds a DataForSEO key under Settings → Keys." };
  if (!provider.questions) {
    return { ok: false, reason: `${searchDataVendorLabel(provider.vendor)} doesn't give Google's "People also ask" questions through its API. A DataForSEO key does.` };
  }
  const country = await keywordCountry(workspaceId);
  let list;
  try {
    const { granted, caps } = await reserveLookups(workspaceId, "questions", 1, now);
    if (!granted) return { ok: false, reason: capReachedLine("questions", caps) };
    list = await provider.questions(kw.phrase, country);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await writeAudit({ workspaceId, action: "keywords.questions_failed", entityType: "keyword", entityId: kw.id, meta: { vendor: provider.vendor, error: error.slice(0, 300) } });
    return { ok: false, reason: error.slice(0, 300) };
  }
  await db.keyword.update({
    where: { id: kw.id },
    data: { questions: JSON.stringify(list), questionsAt: now, questionsSource: `${searchDataVendorLabel(provider.vendor)} · ${country}` },
  });
  await writeAudit({ workspaceId, action: "keywords.questions_fetched", entityType: "keyword", entityId: kw.id, meta: { vendor: provider.vendor, country, count: list.length } });
  return { ok: true, count: list.length, vendor: searchDataVendorLabel(provider.vendor), fresh: true };
}

export type DifficultyResult =
  | { ok: true; vendor: string; measured: number; noData: number; skipped: number }
  | { ok: false; reason: string };

/**
 * Difficulty for the workspace's active keywords (or `phrases`), within what's left of the month's cap — the
 * keywords measured longest ago first. Rides on the volume refresh (the button and the monthly refresh).
 */
export async function syncKeywordDifficulty(workspaceId: string, phrases?: string[]): Promise<DifficultyResult> {
  const provider = await getSearchDataProvider(workspaceId);
  if (!provider) return { ok: false, reason: "no provider" };
  // Keywords Everywhere's API has none: not a failure, the page's column says so.
  if (!provider.difficulty) return { ok: false, reason: "no provider" };
  const rows = await db.keyword.findMany({
    where: { workspaceId, ...(phrases ? { phrase: { in: phrases } } : { status: "active" }) },
    select: { id: true, phrase: true },
    orderBy: [{ difficultyAt: { sort: "asc", nulls: "first" } }],
    take: 1000,
  });
  if (!rows.length) return { ok: true, vendor: provider.vendor, measured: 0, noData: 0, skipped: 0 };
  let take = rows;
  const country = await keywordCountry(workspaceId);
  let got: Map<string, number | null>;
  try {
    const { granted, caps } = await reserveLookups(workspaceId, "difficulty", rows.length);
    if (!granted) return { ok: false, reason: capReachedLine("difficulty", caps) };
    take = rows.slice(0, granted);
    got = await provider.difficulty([...new Set(take.map((r) => r.phrase.toLowerCase()))], country);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await writeAudit({ workspaceId, action: "keywords.difficulty_failed", entityType: "keyword", meta: { vendor: provider.vendor, error: error.slice(0, 300) } });
    return { ok: false, reason: error.slice(0, 300) };
  }
  const now = new Date();
  let measured = 0;
  let noData = 0;
  for (const r of take) {
    const d = got.get(r.phrase.toLowerCase()) ?? null;
    await db.keyword.update({ where: { id: r.id }, data: { difficulty: d, difficultyAt: now } });
    if (d != null) measured++;
    else noData++;
  }
  await writeAudit({ workspaceId, action: "keywords.difficulty_synced", entityType: "keyword", meta: { vendor: provider.vendor, country, measured, noData, skipped: rows.length - take.length } });
  return { ok: true, vendor: provider.vendor, measured, noData, skipped: rows.length - take.length };
}
