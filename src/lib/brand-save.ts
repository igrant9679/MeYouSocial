import { db } from "@/lib/db";
import { jobs } from "@/lib/jobs";
import { storage } from "@/lib/storage";
import { writeAudit } from "@/lib/governance";
import { setWorkspaceSetting } from "@/lib/settings";
import { richTextToPlainText, sanitizeRichHtml } from "@/lib/richtext";
import { BRAND_DOC_MAX_BYTES, brandDocFormat, brandDocNeedsJob, extractBrandDocSync } from "@/lib/brand-docs";
import { IMAGE_STYLE_KEY } from "@/lib/social/image-styles";
import { heldLine } from "@/lib/settings-shares";
import { FRAME_HANDLE_KEY, FRAME_ICONS_KEY, FRAME_KEY, FRAME_WEBSITE_KEY, cleanHandle, websiteLabel } from "@/lib/social/frame";
import {
  BRAND_GROUPS,
  groupTitle,
  refusedFor, refusedWebsite,
  saveGroups,
  type BrandSave,
  type GroupKey,
  type ListKey,
} from "@/lib/brand-summary";

/**
 * Brand's one Save (2026-12-06): writes what the page posted and nothing else (lib/brand-summary.ts savePayload).
 *
 * - Everything is checked BEFORE anything is written: who may change each group (Company: an editor; the rest: an
 *   admin — an editor's save that touches an admin's group is refused whole), that every entry and document named
 *   still exists, and that a new file can be read. A refused save writes nothing.
 * - Only the fields that changed are written, so a page left open doesn't put back what someone else changed since.
 * - The description is sanitised and its plain text derived HERE, never trusted from the browser: `description` is
 *   what every prompt is grounded in (the same rule saveOrgProfileAction kept).
 * - Nothing here is AI-assisted: these rows are injected into every generation as fact (brandContextBlock).
 */

/** `warn`: saved, but something in it needs looking at (a file stored with no readable text). */
export type BrandSaveResult = { ok: string; anchor: string | null; warn: boolean } | { error: string; group: GroupKey | null };

const RELOAD = "Someone changed Brand while you were editing. Reload the page to see it as it is now; your typing here is still on screen.";

const KIT_FIELDS = ["primaryColor", "secondaryColor", "accentColor", "headingFont", "bodyFont", "logoUrl", "footerCredit"] as const;
const KIND: Record<ListKey, string> = { diffs: "differentiator", products: "feature" };

export async function applyBrandSave(input: {
  workspaceId: string;
  userId: string;
  isAdmin: boolean;
  save: BrandSave;
  file: File | null;
}): Promise<BrandSaveResult> {
  const { workspaceId, userId, isAdmin, save } = input;

  const refused = refusedFor(save, isAdmin);
  if (refused.length) {
    return { error: `Only an admin can change ${refused.map((g) => groupTitle(g).toLowerCase()).join(", ")}. Your other changes were not saved either.`, group: refused[0] };
  }
  if (refusedWebsite(save, isAdmin)) return { error: "Only an admin can change your website's address. Your other changes were not saved either.", group: "company" };
  const groups = saveGroups(save);
  if (!groups.length) return { ok: "There was nothing new to save.", anchor: null, warn: false };

  // ── Check everything first ────────────────────────────────────────────────
  const lists = (Object.keys(save.lists) as ListKey[]).filter((k) => save.lists[k]);
  const existingFacts = lists.length
    ? await db.brandFact.findMany({ where: { workspaceId, kind: { in: lists.map((k) => KIND[k]) } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] })
    : [];
  for (const k of lists) {
    const ids = new Set(existingFacts.filter((f) => f.kind === KIND[k]).map((f) => f.id));
    if (save.lists[k]!.list.some((f) => f.id && !ids.has(f.id))) return { error: RELOAD, group: k };
  }

  const docIds = save.docs.map((d) => d.id);
  const existingDocs = docIds.length ? await db.brandDocument.findMany({ where: { workspaceId, id: { in: docIds } } }) : [];
  const docById = new Map(existingDocs.map((d) => [d.id, d]));
  for (const op of save.docs) {
    const doc = docById.get(op.id);
    if (!doc) {
      if (op.remove) continue; // already gone: what was asked for
      return { error: RELOAD, group: "docs" };
    }
    if (op.retry && !doc.storageKey) return { error: `${quote(doc.name)} was pasted text, so there is nothing to read again.`, group: "docs" };
  }

  const file = save.newDoc?.file ? input.file : null;
  if (save.newDoc?.file) {
    if (!file || file.size === 0) return { error: "The document's file didn't arrive. Choose it again.", group: "docs" };
    if (file.size > BRAND_DOC_MAX_BYTES) {
      return { error: `That file is ${(file.size / 1024 / 1024).toFixed(1)}MB. The limit is ${BRAND_DOC_MAX_BYTES / 1024 / 1024}MB.`, group: "docs" };
    }
    if (!brandDocFormat(file.name, file.type)) {
      return { error: "That file type can't be read. Choose a .docx, .pdf, .txt, .md, .csv or .rtf file, or paste the text instead.", group: "docs" };
    }
  }

  // ── The values ─────────────────────────────────────────────────────────────
  const f = save.fields;
  const held = "style" in f || "frame" in f || "icons" in f ? await heldLine(workspaceId, IMAGE_STYLE_KEY) : null;
  if (held) return { error: held, group: "images" };
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const kit: Record<string, string | null> = {};
  for (const k of KIT_FIELDS) if (k in f) kit[k] = k.endsWith("Color") ? (str(f[k])?.toLowerCase() ?? null) : str(f[k]);

  const org: { description?: string | null; descriptionHtml?: string | null; industry?: string | null; audience?: string | null } = {};
  if ("descriptionHtml" in f) {
    const rawHtml = String(f.descriptionHtml ?? "").trim();
    const html = rawHtml ? sanitizeRichHtml(rawHtml) : "";
    org.descriptionHtml = html || null;
    // No HTML (the editor never ran) means the plain text is the truth, so the field degrades instead of blanking.
    org.description = html ? richTextToPlainText(html) || null : str(f.description);
  }
  if ("industry" in f) org.industry = str(f.industry);
  if ("audience" in f) org.audience = str(f.audience);

  // A new document: stored and, when it costs nothing, read before the rows are written.
  let docRow: { name: string; storageKey: string | null; mimeType: string | null; bytes: number | null; text: string | null; chars: number; extractError: string | null; state: string } | null = null;
  let docNote = "";
  let docWarn = false;
  let docNeedsJob = false;
  if (save.newDoc && !save.newDoc.file) {
    const name = save.newDoc.name || "Pasted notes";
    const text = save.newDoc.text;
    docRow = { name, storageKey: null, mimeType: null, bytes: null, text, chars: text.length, extractError: null, state: "ready" };
    docNote = ` ${quote(name)} added: ${text.length.toLocaleString()} characters.`;
  } else if (file) {
    const bytes = Buffer.from(await file.arrayBuffer());
    const stored = await storage.put(file.name, bytes, file.type || "application/octet-stream", workspaceId);
    const name = save.newDoc!.name || file.name;
    const format = brandDocFormat(file.name, file.type)!;
    if (brandDocNeedsJob(format)) {
      // A PDF is read by a model in a job, so the save returns now instead of holding the request open.
      docNeedsJob = true;
      docRow = { name, storageKey: stored.key, mimeType: file.type || null, bytes: file.size, text: null, chars: 0, extractError: null, state: "extracting" };
      docNote = ` ${quote(name)} is being read now. Reload in a moment to see how much text came out.`;
    } else {
      const result = extractBrandDocSync(file.name, file.type || null, bytes)!;
      const bad = "error" in result;
      docRow = {
        name, storageKey: stored.key, mimeType: file.type || null, bytes: file.size,
        text: bad ? null : result.text, chars: bad ? 0 : result.text.length, extractError: bad ? result.error : null, state: bad ? "failed" : "ready",
      };
      // A stored file that contributes nothing must never read as a success.
      docWarn = bad;
      docNote = bad
        ? ` ${quote(name)} was stored, but no text could be read from it: ${result.error}`
        : ` ${quote(name)} added: ${result.text.length.toLocaleString()} characters${result.truncated ? ", cut to the limit for one document" : ""}.`;
    }
  }

  // ── Write ──────────────────────────────────────────────────────────────────
  const createdDoc = await db.$transaction(async (tx) => {
    if (Object.keys(kit).length) {
      await tx.brandKit.upsert({ where: { workspaceId }, update: kit, create: { workspaceId, ...kit } });
    }
    if (Object.keys(org).length) {
      await tx.orgProfile.upsert({ where: { workspaceId }, update: org, create: { workspaceId, ...org } });
    }
    for (const k of lists) {
      const { list, removed } = save.lists[k]!;
      const kind = KIND[k];
      if (removed.length) await tx.brandFact.deleteMany({ where: { workspaceId, kind, id: { in: removed } } });
      let pos = 0;
      for (const item of list) {
        pos++;
        const data = { title: item.title, detail: item.detail || null, subject: k === "products" ? item.subject || null : null, position: pos };
        if (item.id) await tx.brandFact.update({ where: { id: item.id }, data });
        else await tx.brandFact.create({ data: { workspaceId, kind, ...data } });
      }
      // An entry someone else added while this page was open stays, after this list.
      const listed = new Set(list.map((x) => x.id).filter(Boolean));
      for (const other of existingFacts.filter((x) => x.kind === kind && !listed.has(x.id) && !removed.includes(x.id))) {
        pos++;
        await tx.brandFact.update({ where: { id: other.id }, data: { position: pos } });
      }
    }
    for (const op of save.docs) {
      if (!docById.has(op.id)) continue;
      if (op.remove) {
        // ⚠ The row goes, the stored bytes stay — as the delete button's path (lib/deletable.ts) does.
        await tx.brandDocument.deleteMany({ where: { workspaceId, id: op.id } });
        continue;
      }
      const data: { includeInContext?: boolean; state?: string; extractError?: null } = {};
      if (op.inUse !== undefined) data.includeInContext = op.inUse;
      if (op.retry) Object.assign(data, { state: "extracting", extractError: null });
      if (Object.keys(data).length) await tx.brandDocument.update({ where: { id: op.id }, data });
    }
    return docRow ? tx.brandDocument.create({ data: { workspaceId, ...docRow } }) : null;
  });

  if ("style" in f) await setWorkspaceSetting(workspaceId, IMAGE_STYLE_KEY, String(f.style));
  if ("frame" in f) await setWorkspaceSetting(workspaceId, FRAME_KEY, String(f.frame));
  if ("handle" in f) await setWorkspaceSetting(workspaceId, FRAME_HANDLE_KEY, cleanHandle(String(f.handle)) ?? "");
  if ("website" in f) await setWorkspaceSetting(workspaceId, FRAME_WEBSITE_KEY, websiteLabel(String(f.website)) ?? "");
  // ⚠ Default-on: absent means shown, so "off" is written explicitly.
  if ("icons" in f) await setWorkspaceSetting(workspaceId, FRAME_ICONS_KEY, f.icons ? "true" : "false");

  const reread = save.docs.filter((d) => d.retry && !d.remove && docById.has(d.id)).map((d) => d.id);
  if (createdDoc && docNeedsJob) reread.push(createdDoc.id);
  for (const id of reread) {
    await jobs.enqueue("brand.extractdoc", { workspaceId, documentId: id }, { refId: id, workspaceId });
  }

  await writeAudit({
    workspaceId,
    actorId: userId,
    action: "brand.saved",
    entityType: "workspace",
    entityId: workspaceId,
    meta: {
      groups,
      fields: Object.keys(f),
      lists: Object.fromEntries(lists.map((k) => [k, { entries: save.lists[k]!.list.length, removed: save.lists[k]!.removed.length }])),
      docs: save.docs,
    },
  });
  if (createdDoc) {
    await writeAudit({
      workspaceId, actorId: userId, action: "brand.document_added", entityType: "brand_document", entityId: createdDoc.id,
      meta: { name: createdDoc.name, source: createdDoc.storageKey ? "upload" : "pasted", state: createdDoc.state, chars: createdDoc.chars },
    });
  }

  const rereadNote = save.docs.some((d) => d.retry) ? " The document is being read again; reload in a moment." : "";
  const anchor = BRAND_GROUPS.find((g) => g.key === groups[0])?.anchor ?? null;
  return { ok: `Saved. What is written and made from now on uses it. Nothing already published changes.${docNote}${rereadNote}`, anchor, warn: docWarn };
}

function quote(s: string) {
  return `“${s}”`;
}
