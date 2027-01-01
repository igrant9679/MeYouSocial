/**
 * Brand's one page (2026-12-06, the owner's "Build Brand", from the "Brand" mock-up): seven groups, each saying in
 * one line what it holds and whether it is in place; ONE "Save changes" for the whole page with a count of what is
 * unsaved; two live previews — the post picture's frame and the words the writer is given.
 *
 * Pure: no database, no React. The page reads the rows and hands them to `savedDraft`; the editor keeps a draft and
 * asks this module what changed, what is missing and what the previews show; the save action reads the posted
 * payload back through `parseBrandSave`, so the browser and the server agree on every rule.
 *
 * ⚠ One editor per field (INVARIANTS "Brand is one page…"): every field below is edited here and nowhere else.
 * Topics, experts, keywords, accounts, tone and the app's own colour and logo are only counted here, with a link to
 * where each is kept.
 */

import { cleanHandle, frameLabel, parseFrameLayout, websiteLabel } from "@/lib/social/frame";
import { imageStyleLabel, parseImageStyle } from "@/lib/social/image-styles";
import {
  BRAND_DOC_CONTEXT_BUDGET,
  BRAND_DOCS_IN_PROMPT,
  BRAND_FACTS_IN_PROMPT,
  articleCompanyLine,
  renderBrandContext,
  type ContextDoc,
  type ContextFact,
} from "@/lib/brand-context-text";

// ── Groups ──────────────────────────────────────────────────────────────────

export type GroupKey = "colours" | "logo" | "images" | "company" | "diffs" | "products" | "docs";
export type ListKey = "diffs" | "products";

export const BRAND_GROUPS: ReadonlyArray<{
  key: GroupKey;
  title: string;
  /** The element id, and what `/brand#…` opens. "identity" and "post-images" are the old section anchors. */
  anchor: string;
  /** The "Still missing" chip; empty for a group that is never missing. */
  missing: string;
  /** Only an admin may change it (Company: an editor too). */
  admin: boolean;
}> = [
  { key: "colours", title: "Colours and type", anchor: "identity", missing: "A primary colour", admin: true },
  { key: "logo", title: "Logo and footer", anchor: "logo", missing: "A logo", admin: true },
  { key: "images", title: "Post images", anchor: "post-images", missing: "", admin: true },
  { key: "company", title: "Company", anchor: "company", missing: "What the company does", admin: false },
  { key: "diffs", title: "What makes us different", anchor: "different", missing: "What makes us different", admin: true },
  { key: "products", title: "Products and services", anchor: "products", missing: "Products and services", admin: true },
  { key: "docs", title: "Documents the writing draws on", anchor: "documents", missing: "A document in use", admin: true },
];

const GROUP_KEYS = BRAND_GROUPS.map((g) => g.key);
export const isGroupKey = (v: unknown): v is GroupKey => typeof v === "string" && (GROUP_KEYS as string[]).includes(v);
export const groupTitle = (k: GroupKey) => BRAND_GROUPS.find((g) => g.key === k)!.title;
export const groupAdminOnly = (k: GroupKey) => BRAND_GROUPS.find((g) => g.key === k)!.admin;

/** The group a `/brand#…` link opens. "#context" was the brand-context card, whose first part is the differences. */
export function groupForHash(hash: string | null | undefined): GroupKey | null {
  const h = String(hash ?? "").replace(/^#/, "").trim().toLowerCase();
  if (!h) return null;
  if (h === "context") return "diffs";
  return BRAND_GROUPS.find((g) => g.anchor === h || g.key === h)?.key ?? null;
}

// ── The draft ─────────────────────────────────────────────────────────────────

export type FactDraft = {
  /** Null until saved. */
  id: string | null;
  /** Stable for React while unsaved. */
  key: string;
  subject: string;
  title: string;
  detail: string;
};

export type DocDraft = {
  id: string;
  name: string;
  state: "ready" | "extracting" | "failed";
  chars: number;
  /** An uploaded file (it can be read again); pasted text cannot. */
  uploaded: boolean;
  error: string | null;
  inUse: boolean;
  /** Staged: deleted on save. */
  remove: boolean;
  /** Staged: read again on save (a failed upload). */
  retry: boolean;
  /** The start of the text, one character past what any prompt can carry, so "(excerpt)" is decided as in the prompt. */
  excerpt: string;
};

export type NewDoc = { name: string; fileName: string | null; fileBytes: number; text: string };

export type BrandDraft = {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  headingFont: string;
  bodyFont: string;
  logoUrl: string;
  footerCredit: string;
  style: string;
  frame: string;
  handle: string;
  website: string;
  icons: boolean;
  descriptionHtml: string;
  /** The plain projection of the description, what the writer is given. */
  description: string;
  industry: string;
  audience: string;
  diffs: FactDraft[];
  products: FactDraft[];
  docs: DocDraft[];
  newDoc: NewDoc | null;
};

export type ScalarField =
  | "primaryColor" | "secondaryColor" | "accentColor" | "headingFont" | "bodyFont"
  | "logoUrl" | "footerCredit"
  | "style" | "frame" | "handle" | "website" | "icons"
  | "descriptionHtml" | "industry" | "audience";

type FieldKind = "colour" | "text" | "html" | "bool";

export const BRAND_FIELDS: ReadonlyArray<{ field: ScalarField; group: GroupKey; label: string; kind: FieldKind; max: number }> = [
  { field: "primaryColor", group: "colours", label: "Primary colour", kind: "colour", max: 7 },
  { field: "secondaryColor", group: "colours", label: "Second colour", kind: "colour", max: 7 },
  { field: "accentColor", group: "colours", label: "Accent colour", kind: "colour", max: 7 },
  { field: "headingFont", group: "colours", label: "Heading font", kind: "text", max: 80 },
  { field: "bodyFont", group: "colours", label: "Body font", kind: "text", max: 80 },
  { field: "logoUrl", group: "logo", label: "Logo address", kind: "text", max: 500 },
  { field: "footerCredit", group: "logo", label: "Footer credit", kind: "text", max: 300 },
  { field: "style", group: "images", label: "Picture style", kind: "text", max: 20 },
  { field: "frame", group: "images", label: "Frame on the picture", kind: "text", max: 20 },
  { field: "handle", group: "images", label: "Handle on the frame", kind: "text", max: 60 },
  { field: "icons", group: "images", label: "Network icons on the frame", kind: "bool", max: 0 },
  // ⚠ An admin's, though the group is an editor's too (`refusedWebsite`): Publisher reads this site, and post pictures show it.
  { field: "website", group: "company", label: "Your website", kind: "text", max: 200 },
  { field: "descriptionHtml", group: "company", label: "What the company does", kind: "html", max: 40_000 },
  { field: "industry", group: "company", label: "Industry", kind: "text", max: 200 },
  { field: "audience", group: "company", label: "Who it is for", kind: "text", max: 300 },
];

export const FACT_LIMITS = { title: 200, detail: 1000, subject: 120, perList: 60 } as const;
export const NEW_DOC_LIMITS = { name: 200, text: 200_000 } as const;

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (v: string) => HEX.test(v.trim());

type Row<T> = T | null | undefined;

/** The page's saved state, from the rows. Settings arrive raw (as stored); facts and documents in the owner's order. */
export function savedDraft(r: {
  kit: Row<{ primaryColor: string | null; secondaryColor: string | null; accentColor: string | null; headingFont: string | null; bodyFont: string | null; logoUrl: string | null; footerCredit: string | null }>;
  org: Row<{ description: string | null; descriptionHtml: string | null; industry: string | null; audience: string | null }>;
  style: string;
  frame: string;
  handle: string;
  website: string;
  icons: string;
  facts: Array<{ id: string; kind: string; subject: string | null; title: string; detail: string | null }>;
  docs: Array<{ id: string; name: string; state: string; chars: number; storageKey: string | null; includeInContext: boolean; text: string | null; extractError: string | null }>;
}): BrandDraft {
  const fact = (f: (typeof r.facts)[number]): FactDraft => ({ id: f.id, key: f.id, subject: f.subject ?? "", title: f.title, detail: f.detail ?? "" });
  return {
    primaryColor: r.kit?.primaryColor ?? "",
    secondaryColor: r.kit?.secondaryColor ?? "",
    accentColor: r.kit?.accentColor ?? "",
    headingFont: r.kit?.headingFont ?? "",
    bodyFont: r.kit?.bodyFont ?? "",
    logoUrl: r.kit?.logoUrl ?? "",
    footerCredit: r.kit?.footerCredit ?? "",
    style: parseImageStyle(r.style),
    frame: parseFrameLayout(r.frame),
    handle: r.handle ?? "",
    website: r.website ?? "",
    // ⚠ Default-on: absent means shown.
    icons: r.icons !== "false",
    descriptionHtml: r.org?.descriptionHtml ?? "",
    description: r.org?.description ?? "",
    industry: r.org?.industry ?? "",
    audience: r.org?.audience ?? "",
    diffs: r.facts.filter((f) => f.kind === "differentiator").map(fact),
    products: r.facts.filter((f) => f.kind === "feature").map(fact),
    docs: r.docs.map((d) => ({
      id: d.id,
      name: d.name,
      state: d.state === "ready" || d.state === "failed" ? d.state : "extracting",
      chars: d.chars,
      uploaded: Boolean(d.storageKey),
      error: d.extractError,
      inUse: d.includeInContext,
      remove: false,
      retry: false,
      excerpt: (d.text ?? "").slice(0, BRAND_DOC_CONTEXT_BUDGET + 1),
    })),
    newDoc: null,
  };
}

// ── What changed ──────────────────────────────────────────────────────────────

export type BrandChange = { group: GroupKey; text: string };

const t = (v: unknown) => String(v ?? "").trim();
const normHtml = (v: string) => v.replace(/\s+/g, " ").trim();

function sameField(kind: FieldKind, a: unknown, b: unknown): boolean {
  if (kind === "bool") return Boolean(a) === Boolean(b);
  if (kind === "colour") return t(a).toLowerCase() === t(b).toLowerCase();
  if (kind === "html") return normHtml(String(a ?? "")) === normHtml(String(b ?? ""));
  return t(a) === t(b);
}

/** A title in a sentence: quoted, cut at 40. */
export function quoted(s: string): string {
  const v = t(s);
  return `“${v.length > 40 ? `${v.slice(0, 39).trimEnd()}…` : v}”`;
}

/** What a new document is called: the name typed, else the file's, else what the server calls pasted text. */
export function newDocName(d: NewDoc): string {
  return t(d.name) || d.fileName || "Pasted notes";
}

export const hasNewDoc = (d: NewDoc | null | undefined): d is NewDoc => Boolean(d && (d.fileName || t(d.text)));

function factChanges(group: ListKey, saved: FactDraft[], draft: FactDraft[]): BrandChange[] {
  const out: BrandChange[] = [];
  const savedById = new Map(saved.map((f) => [f.id, f]));
  const kept = new Set<string>();
  for (const f of draft) {
    const s = f.id ? savedById.get(f.id) : undefined;
    if (!s) {
      out.push({ group, text: `Added ${quoted(f.title || "a new entry")}` });
      continue;
    }
    kept.add(s.id!);
    if (t(s.title) !== t(f.title) || t(s.detail) !== t(f.detail) || t(s.subject) !== t(f.subject)) {
      out.push({ group, text: `Edited ${quoted(f.title || s.title)}` });
    }
  }
  for (const s of saved) if (!kept.has(s.id!)) out.push({ group, text: `Removed ${quoted(s.title)}` });
  const before = saved.filter((s) => kept.has(s.id!)).map((s) => s.id).join("|");
  const after = draft.filter((f) => f.id && savedById.has(f.id)).map((f) => f.id).join("|");
  if (before !== after) out.push({ group, text: "New order" });
  return out;
}

/** Every unsaved change, in the page's order. The count beside Save is its length. */
export function brandChanges(saved: BrandDraft, draft: BrandDraft): BrandChange[] {
  const out: BrandChange[] = [];
  for (const g of GROUP_KEYS) {
    for (const f of BRAND_FIELDS) {
      if (f.group === g && !sameField(f.kind, saved[f.field], draft[f.field])) out.push({ group: g, text: f.label });
    }
    if (g === "diffs" || g === "products") out.push(...factChanges(g, saved[g], draft[g]));
    if (g === "docs") {
      const savedDocs = new Map(saved.docs.map((d) => [d.id, d]));
      for (const d of draft.docs) {
        const s = savedDocs.get(d.id);
        if (!s) continue;
        if (d.remove) {
          out.push({ group: g, text: `Remove ${quoted(d.name)}` });
          continue;
        }
        if (d.inUse !== s.inUse) out.push({ group: g, text: d.inUse ? `Use ${quoted(d.name)}` : `Stop using ${quoted(d.name)}` });
        if (d.retry) out.push({ group: g, text: `Read ${quoted(d.name)} again` });
      }
      if (hasNewDoc(draft.newDoc)) out.push({ group: g, text: `Add ${quoted(newDocName(draft.newDoc))}` });
    }
  }
  return out;
}

export function saveLine(count: number): string {
  if (count <= 0) return "Everything is saved";
  return `${count} unsaved ${count === 1 ? "change" : "changes"}`;
}

// ── What would be refused ─────────────────────────────────────────────────────

export type BrandProblem = { group: GroupKey; text: string };

export const COLOUR_PROBLEM = "Type a colour as # and six letters or digits, like #0D5A84.";
export const handleProblem = (v: string) => `${quoted(v)} isn't a handle. Type it as it appears on the networks, like @LSIMedia, with no spaces.`;
export const websiteProblem = (v: string) => `${quoted(v)} isn't a web address. Type it like www.example.com.`;
export const EMPTY_FACT_PROBLEM = "An entry has no words. Write it or remove it.";
export const LONG_LIST_PROBLEM = `A list holds at most ${FACT_LIMITS.perList} entries.`;

/**
 * What Save would refuse, for the values that changed (a value saved long ago is not this save's business). The
 * server says the same through `parseBrandSave`; saying it here keeps the person's typing on the page.
 */
export function draftProblems(saved: BrandDraft, draft: BrandDraft, opts: { maxDocBytes: number }): BrandProblem[] {
  const out: BrandProblem[] = [];
  const changed = (f: ScalarField) => {
    const def = BRAND_FIELDS.find((x) => x.field === f)!;
    return !sameField(def.kind, saved[f], draft[f]);
  };
  for (const f of ["primaryColor", "secondaryColor", "accentColor"] as const) {
    if (changed(f) && t(draft[f]) && !isHex(draft[f])) out.push({ group: "colours", text: COLOUR_PROBLEM });
  }
  if (changed("handle") && t(draft.handle) && !cleanHandle(draft.handle)) out.push({ group: "images", text: handleProblem(draft.handle) });
  if (changed("website") && t(draft.website) && !websiteLabel(draft.website)) out.push({ group: "company", text: websiteProblem(draft.website) });
  for (const k of ["diffs", "products"] as const) {
    if (draft[k].some((f) => !t(f.title))) out.push({ group: k, text: EMPTY_FACT_PROBLEM });
    if (draft[k].length > FACT_LIMITS.perList) out.push({ group: k, text: LONG_LIST_PROBLEM });
  }
  const nd = draft.newDoc;
  if (nd?.fileName && nd.fileBytes > opts.maxDocBytes) {
    out.push({ group: "docs", text: `That file is ${(nd.fileBytes / 1024 / 1024).toFixed(1)}MB. The limit is ${Math.round(opts.maxDocBytes / 1024 / 1024)}MB.` });
  }
  // One of each: the same sentence twice says nothing more.
  return out.filter((p, i) => out.findIndex((q) => q.group === p.group && q.text === p.text) === i);
}

// ── The save payload ──────────────────────────────────────────────────────────

export type FactPayload = { id: string | null; subject: string; title: string; detail: string };
export type BrandSave = {
  /** Only the fields that changed: a save never rewrites what this person didn't touch. */
  fields: Partial<Record<ScalarField | "description", string | boolean>>;
  /** A list that changed, whole and in order, with the ids removed from it. */
  lists: Partial<Record<ListKey, { list: FactPayload[]; removed: string[] }>>;
  docs: Array<{ id: string; inUse?: boolean; remove?: boolean; retry?: boolean }>;
  /** A pasted document's text, or `file` for the file posted beside the payload. */
  newDoc: { name: string; text: string; file: boolean } | null;
};

/** What Save posts: what changed and nothing else. */
export function savePayload(saved: BrandDraft, draft: BrandDraft): BrandSave {
  const fields: BrandSave["fields"] = {};
  for (const f of BRAND_FIELDS) {
    if (!sameField(f.kind, saved[f.field], draft[f.field])) fields[f.field] = f.kind === "bool" ? Boolean(draft[f.field]) : String(draft[f.field] ?? "");
  }
  if ("descriptionHtml" in fields) fields.description = draft.description;
  const lists: BrandSave["lists"] = {};
  for (const k of ["diffs", "products"] as const) {
    if (!factChanges(k, saved[k], draft[k]).length) continue;
    const keep = new Set(draft[k].map((f) => f.id).filter(Boolean));
    lists[k] = {
      list: draft[k].map((f) => ({ id: f.id, subject: f.subject, title: f.title, detail: f.detail })),
      removed: saved[k].map((f) => f.id!).filter((id) => !keep.has(id)),
    };
  }
  const savedDocs = new Map(saved.docs.map((d) => [d.id, d]));
  const docs: BrandSave["docs"] = [];
  for (const d of draft.docs) {
    const s = savedDocs.get(d.id);
    if (!s) continue;
    if (d.remove) docs.push({ id: d.id, remove: true });
    else if (d.inUse !== s.inUse || d.retry) docs.push({ id: d.id, ...(d.inUse !== s.inUse ? { inUse: d.inUse } : {}), ...(d.retry ? { retry: true } : {}) });
  }
  const nd = draft.newDoc;
  return {
    fields,
    lists,
    docs,
    newDoc: hasNewDoc(nd) ? { name: t(nd.name), text: nd.fileName ? "" : nd.text, file: Boolean(nd.fileName) } : null,
  };
}

/** The groups a payload touches, read from what it carries (never from a list the browser sends). */
export function saveGroups(save: BrandSave): GroupKey[] {
  const set = new Set<GroupKey>();
  for (const f of BRAND_FIELDS) if (f.field in save.fields) set.add(f.group);
  if ("description" in save.fields) set.add("company");
  for (const k of ["diffs", "products"] as const) if (save.lists[k]) set.add(k);
  if (save.docs.length || save.newDoc) set.add("docs");
  return GROUP_KEYS.filter((k) => set.has(k));
}

export type ParsedSave = { ok: true; save: BrandSave } | { ok: false; error: string; group: GroupKey | null };

const BAD_REQUEST = "The page sent something it shouldn't. Reload Brand and try again.";

/**
 * The posted payload, checked as the browser checked it. Values are trimmed and cut to their column; anything the
 * frame couldn't print or a colour that isn't one is refused with the sentence the page shows.
 */
export function parseBrandSave(raw: unknown): ParsedSave {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw);
    } catch {
      return { ok: false, error: BAD_REQUEST, group: null };
    }
  }
  if (!v || typeof v !== "object") return { ok: false, error: BAD_REQUEST, group: null };
  const o = v as Record<string, unknown>;
  const fieldsIn = (o.fields && typeof o.fields === "object" ? o.fields : {}) as Record<string, unknown>;
  const fields: BrandSave["fields"] = {};
  for (const def of BRAND_FIELDS) {
    if (!(def.field in fieldsIn)) continue;
    const val = fieldsIn[def.field];
    if (def.kind === "bool") {
      if (typeof val !== "boolean") return { ok: false, error: BAD_REQUEST, group: def.group };
      fields[def.field] = val;
      continue;
    }
    if (typeof val !== "string") return { ok: false, error: BAD_REQUEST, group: def.group };
    const s = def.kind === "html" ? val.trim() : t(val);
    if (def.kind === "colour" && s && !isHex(s)) return { ok: false, error: COLOUR_PROBLEM, group: def.group };
    if (def.field === "handle" && s && !cleanHandle(s)) return { ok: false, error: handleProblem(s), group: def.group };
    if (def.field === "website" && s && !websiteLabel(s)) return { ok: false, error: websiteProblem(s), group: def.group };
    fields[def.field] = def.field === "style" ? parseImageStyle(s) : def.field === "frame" ? parseFrameLayout(s) : s.slice(0, def.max);
  }
  if ("description" in fieldsIn) {
    if (typeof fieldsIn.description !== "string") return { ok: false, error: BAD_REQUEST, group: "company" };
    fields.description = fieldsIn.description.trim().slice(0, 40_000);
  }

  const listsIn = (o.lists && typeof o.lists === "object" ? o.lists : {}) as Record<string, unknown>;
  const lists: BrandSave["lists"] = {};
  for (const k of ["diffs", "products"] as const) {
    const l = listsIn[k] as { list?: unknown; removed?: unknown } | undefined;
    if (!l) continue;
    if (!Array.isArray(l.list) || !Array.isArray(l.removed) || l.removed.some((id) => typeof id !== "string")) {
      return { ok: false, error: BAD_REQUEST, group: k };
    }
    if (l.list.length > FACT_LIMITS.perList) return { ok: false, error: LONG_LIST_PROBLEM, group: k };
    const list: FactPayload[] = [];
    for (const item of l.list as unknown[]) {
      const f = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const id = f.id == null ? null : typeof f.id === "string" && f.id ? f.id : undefined;
      if (id === undefined) return { ok: false, error: BAD_REQUEST, group: k };
      const title = t(f.title).slice(0, FACT_LIMITS.title);
      if (!title) return { ok: false, error: EMPTY_FACT_PROBLEM, group: k };
      list.push({ id, subject: k === "products" ? t(f.subject).slice(0, FACT_LIMITS.subject) : "", title, detail: t(f.detail).slice(0, FACT_LIMITS.detail) });
    }
    const ids = list.map((f) => f.id).filter(Boolean);
    if (new Set(ids).size !== ids.length) return { ok: false, error: BAD_REQUEST, group: k };
    lists[k] = { list, removed: [...new Set(l.removed as string[])].filter((id) => !ids.includes(id)) };
  }

  const docs: BrandSave["docs"] = [];
  if (o.docs != null) {
    if (!Array.isArray(o.docs)) return { ok: false, error: BAD_REQUEST, group: "docs" };
    for (const item of o.docs as unknown[]) {
      const d = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      if (typeof d.id !== "string" || !d.id) return { ok: false, error: BAD_REQUEST, group: "docs" };
      const op: BrandSave["docs"][number] = { id: d.id };
      if (d.remove === true) op.remove = true;
      else {
        if (typeof d.inUse === "boolean") op.inUse = d.inUse;
        if (d.retry === true) op.retry = true;
      }
      if (op.remove || op.inUse !== undefined || op.retry) docs.push(op);
    }
  }

  let newDoc: BrandSave["newDoc"] = null;
  if (o.newDoc != null) {
    const n = (typeof o.newDoc === "object" ? o.newDoc : {}) as Record<string, unknown>;
    const file = n.file === true;
    const text = typeof n.text === "string" ? n.text.trim().slice(0, NEW_DOC_LIMITS.text) : "";
    if (!file && !text) return { ok: false, error: "Choose a file or paste the document's text.", group: "docs" };
    newDoc = { name: t(n.name).slice(0, NEW_DOC_LIMITS.name), text: file ? "" : text, file };
  }

  return { ok: true, save: { fields, lists, docs, newDoc } };
}

/** The admin-only groups a save touches: refused whole for an editor, never half-written. */
/** The one field of Company that only an admin may change. */
export const refusedWebsite = (save: BrandSave, isAdmin: boolean): boolean => !isAdmin && "website" in save.fields;

export function refusedFor(save: BrandSave, isAdmin: boolean): GroupKey[] {
  return isAdmin ? [] : saveGroups(save).filter(groupAdminOnly);
}

// ── Each group's line ─────────────────────────────────────────────────────────

export type GroupCard = { key: GroupKey; title: string; anchor: string; summary: string; inPlace: boolean; admin: boolean };

export type BrandFacts = {
  /** The app's own accent (Settings → Workspace), what the frame uses without a primary colour. */
  appAccent: string | null;
  /** A logo of at least the frame's 40 px is on file, as saved. */
  logoOnFile: boolean;
  /** What the frame prints for a blank handle or website. */
  foundHandle: string | null;
  foundWebsite: string | null;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The words of a description, for a line that has nothing else to say. */
const words = (s: string) => t(s).split(/\s+/).filter(Boolean).length;

export function groupCards(draft: BrandDraft, saved: BrandDraft, facts: BrandFacts): GroupCard[] {
  const card = (key: GroupKey, summary: string, inPlace: boolean): GroupCard => {
    const g = BRAND_GROUPS.find((x) => x.key === key)!;
    return { key, title: g.title, anchor: g.anchor, summary, inPlace, admin: g.admin };
  };
  const primary = t(draft.primaryColor);
  const colourOk = isHex(primary);
  const heading = t(draft.headingFont);
  // A half-typed colour is named as such: until it is a colour nothing uses it, and Save refuses it.
  const colours = colourOk
    ? `${primary.toUpperCase()}${heading ? ` · ${heading}` : ""}`
    : primary
      ? `“${primary}” is not a colour yet`
      : `No primary colour, so pictures use the app's colour${facts.appAccent ? ` ${facts.appAccent.toUpperCase()}` : ""}`;

  const logoChanged = t(draft.logoUrl) !== t(saved.logoUrl);
  const footer = t(draft.footerCredit);
  const logo = `${logoChanged ? "New logo address, checked when you save" : facts.logoOnFile ? "Logo on file" : "No logo yet"} · ${footer || "no footer credit"}`;

  const frame = parseFrameLayout(draft.frame);
  const handle = t(draft.handle) || facts.foundHandle || "";
  const images = `${imageStyleLabel(parseImageStyle(draft.style))} · ${frameLabel(frame)}${frame !== "off" ? ` · ${handle || "no handle"}` : ""}`;

  const description = t(draft.description);
  const companyParts = [t(draft.industry) || null, t(draft.audience) ? `for ${t(draft.audience)}` : null].filter(Boolean) as string[];
  const company = description
    ? companyParts.length ? companyParts.join(" · ") : `${plural(words(description), "word")} written`
    : `Nothing written yet${companyParts.length ? ` · ${companyParts.join(" · ")}` : ""}`;

  const list = (n: number) => (n ? `${n} listed` : "None listed yet");

  const docs = draft.docs.filter((d) => !d.remove);
  const total = docs.length + (hasNewDoc(draft.newDoc) ? 1 : 0);
  const inUse = docs.filter((d) => d.state === "ready" && d.inUse).length;
  const reading = docs.filter((d) => d.state === "extracting").length;
  const failed = docs.filter((d) => d.state === "failed").length;
  const docLine = total
    ? `${total} added, ${inUse} in use${reading ? `, ${reading} being read` : ""}${failed ? `, ${failed} unreadable` : ""}`
    : "None added yet";

  return [
    card("colours", colours, colourOk),
    card("logo", logo, facts.logoOnFile),
    card("images", images, true),
    card("company", company, Boolean(description)),
    card("diffs", list(draft.diffs.length), draft.diffs.length > 0),
    card("products", list(draft.products.length), draft.products.length > 0),
    card("docs", docLine, inUse > 0),
  ];
}

export function readiness(cards: GroupCard[]): { line: string; complete: boolean; missing: Array<{ key: GroupKey; label: string }> } {
  const missing = cards
    .filter((c) => !c.inPlace)
    .map((c) => ({ key: c.key, label: BRAND_GROUPS.find((g) => g.key === c.key)!.missing || c.title }));
  return { line: `${cards.length - missing.length} of ${cards.length} in place`, complete: missing.length === 0, missing };
}

// ── What the writer is told ───────────────────────────────────────────────────

/** The facts a prompt carries: the owner's first ones by position, both kinds together (lib/motifs.ts reads 60). */
export function promptFacts(draft: BrandDraft): ContextFact[] {
  const merged: Array<ContextFact & { at: number; k: number }> = [
    ...draft.diffs.map((f, i) => ({ kind: "differentiator", subject: null, title: t(f.title), detail: t(f.detail) || null, at: i, k: 0 })),
    ...draft.products.map((f, i) => ({ kind: "feature", subject: t(f.subject) || null, title: t(f.title), detail: t(f.detail) || null, at: i, k: 1 })),
  ].filter((f) => f.title);
  merged.sort((a, b) => a.at - b.at || a.k - b.k);
  return merged.slice(0, BRAND_FACTS_IN_PROMPT).map(({ kind, subject, title, detail }) => ({ kind, subject, title, detail }));
}

/** The documents a prompt carries: in use, with text, the oldest ten (a pasted new one is the newest). */
export function promptDocs(draft: BrandDraft): ContextDoc[] {
  const docs: ContextDoc[] = draft.docs
    .filter((d) => !d.remove && d.inUse && d.state === "ready" && t(d.excerpt))
    .map((d) => ({ name: d.name, text: d.excerpt }));
  const nd = draft.newDoc;
  if (hasNewDoc(nd) && !nd.fileName) docs.push({ name: newDocName(nd), text: nd.text.trim().slice(0, BRAND_DOC_CONTEXT_BUDGET + 1) });
  return docs.slice(0, BRAND_DOCS_IN_PROMPT);
}

export function writerBrief(draft: BrandDraft, tone: string | null, stories: string | null = null): { text: string; words: number; sizeLine: string; notTold: string[] } {
  const company = articleCompanyLine({ description: draft.description, industry: draft.industry, audience: draft.audience });
  const context = renderBrandContext({ tone, facts: promptFacts(draft), stories, docs: promptDocs(draft) });
  const text = [company, context].filter(Boolean).join("\n\n");
  const n = words(text);
  const notTold: string[] = [];
  if (!t(draft.description)) {
    notTold.push(t(draft.industry) || t(draft.audience) ? "What the company does. Without it, the industry and audience aren't sent either." : "What the company does.");
  }
  if (!draft.diffs.some((f) => t(f.title))) notTold.push("What makes the company different.");
  if (!draft.products.some((f) => t(f.title))) notTold.push("Its products and services.");
  if (!promptDocs(draft).length) notTold.push("Anything from its documents.");
  if (hasNewDoc(draft.newDoc) && draft.newDoc.fileName) notTold.push(`${quoted(newDocName(draft.newDoc))} until it is saved and read.`);
  if (!stories) notTold.push("What your customers say (Customer stories).");
  if (!t(tone)) notTold.push("Tone guardrails (they are written in Tone & motifs).");
  return { text, words: n, sizeLine: n ? `About ${plural(n, "word")}.` : "Nothing yet: the writer is told nothing about the company.", notTold };
}

// ── How a post picture looks ──────────────────────────────────────────────────

/** A name at the end of a sentence, with the sentence's full stop unless the name already ends one ("… Inc."). */
export function endWithName(sentence: string, name: string): string {
  const n = t(name);
  return `${sentence}${n}${/[.!?…]$/.test(n) ? "" : "."}`;
}

export function pictureLine(draft: BrandDraft): string {
  return `${imageStyleLabel(parseImageStyle(draft.style))}, ${frameLabel(parseFrameLayout(draft.frame)).toLowerCase()}`;
}

/**
 * The frame sample for the page's values (GET /api/social/frame-sample — typeset by the real renderer, nothing
 * spent). A colour, handle or website half typed sends the saved one, so the sample doesn't flicker to a fallback
 * while someone types; a cleared one is sent empty, so the sample shows what the frame falls back to.
 */
export function frameSampleHref(draft: BrandDraft, saved: BrandDraft): string {
  const p = new URLSearchParams();
  const layout = parseFrameLayout(draft.frame);
  if (layout === "off") p.set("bare", "1");
  else p.set("layout", layout);
  p.set("shape", "wide");
  const colour = (f: "primaryColor" | "secondaryColor" | "accentColor") => {
    const v = t(draft[f]);
    return !v ? "" : isHex(v) ? v.toLowerCase() : t(saved[f]).toLowerCase();
  };
  p.set("primary", colour("primaryColor"));
  p.set("secondary", colour("secondaryColor"));
  p.set("accent", colour("accentColor"));
  const handle = t(draft.handle);
  p.set("handle", !handle || cleanHandle(handle) ? handle : t(saved.handle));
  const website = t(draft.website);
  p.set("website", !website || websiteLabel(website) ? website : t(saved.website));
  p.set("icons", draft.icons ? "1" : "0");
  return `/api/social/frame-sample?${p.toString()}`;
}

// ── Kept elsewhere, used here ─────────────────────────────────────────────────

export type KeptCounts = {
  toneSet: boolean;
  topicsActive: number;
  topicsArchived: number;
  experts: number;
  personas: number;
  /** Customer stories in use, and those waiting to be read. */
  stories: number;
  storiesWaiting: number;
  keywords: number;
  clusters: number;
  socialsConnected: number;
  socialsTotal: number;
  appAccent: string | null;
  appLogo: boolean;
};

export type KeptRow = { id: string; name: string; value: string; href: string; cta: string };

export function keptRows(c: KeptCounts): KeptRow[] {
  return [
    {
      id: "tone", name: "Tone and motifs", href: "/blog/brand", cta: "Open Tone & motifs",
      value: `${c.toneSet ? "Tone guardrails written" : "No tone guardrails yet"} · the 7 motifs, heading style, image sizes`,
    },
    {
      id: "topics", name: "Topics", href: "/ideas/topics", cta: "Open in Ideas",
      value: c.topicsActive ? `${c.topicsActive} in use${c.topicsArchived ? `, ${c.topicsArchived} archived` : ""}` : "None yet",
    },
    {
      id: "people", name: "Experts and personas", href: "/blog/experts", cta: "Open Experts",
      value: c.experts || c.personas ? `${plural(c.experts, "expert")}, ${plural(c.personas, "audience persona")}` : "None yet",
    },
    {
      id: "stories", name: "Customer stories", href: "/brand/stories", cta: "Open Customer stories",
      value: c.stories || c.storiesWaiting ? [c.stories ? `${c.stories} in use` : "", c.storiesWaiting ? `${c.storiesWaiting} to read` : ""].filter(Boolean).join(", ") : "None yet",
    },
    {
      id: "keywords", name: "Keywords", href: "/blog/keywords", cta: "Open Keywords",
      value: c.keywords ? `${plural(c.keywords, "phrase")}${c.clusters ? ` in ${plural(c.clusters, "group")}` : ""}` : "None yet",
    },
    {
      id: "accounts", name: "Social accounts", href: "/admin/connections", cta: "Open in Settings",
      value: c.socialsTotal ? `${c.socialsConnected} of ${c.socialsTotal} connected` : "None connected yet",
    },
    {
      id: "app", name: "The app's colour and logo", href: "/admin/settings", cta: "Open in Settings",
      value: `${c.appAccent ? c.appAccent.toUpperCase() : "The default colour"} · ${c.appLogo ? "logo uploaded, the first one pictures use" : "no logo uploaded"}`,
    },
  ];
}
