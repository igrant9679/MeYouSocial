import { cleanTitle } from "@/lib/list-marker";

/**
 * The video ideas a deep-research report already proposes (E-IDE-15): the list
 * under its "Suggested angles" heading, which the report prompt asks for. Read
 * from the report, not asked of a model again, so "Make ideas from this report"
 * costs nothing and makes exactly what the report says — and makes nothing
 * when the report has no such list.
 *
 * ⚠ Two shapes are read (2026-12-05), because models write both:
 *   · a LIST — each item is an angle ("1. **Title** — why"), deeper items and
 *     plain lines under it are its details;
 *   · BLOCKS — each angle has a line of its own ("**Angle 1: Title**", a deeper
 *     heading, or a bare bold line) and the list under it is its details
 *     ("*Concept:* …", "*Hook:* …"). Read as a list, a real report's twelve
 *     detail bullets were offered as eight ideas titled "*Inspiration:* …".
 * Blocks are only read when an angle's own line comes BEFORE the first list
 * item, so a list keeps meaning what it always did.
 */
export type ReportAngle = { title: string; angle: string };

const SECTION = /suggested angles/i;
// The next section starts at a markdown heading, or at a bold label naming one
// of the report's other sections ("6. **Sources**") — a bare bold line can also
// be an angle's title, so the label has to be one the prompt asks for.
const OTHER_NAMES = "(sources|references|tl;?dr|key facts|contested claims|surprising data( points)?)";
const OTHER_SECTION = new RegExp(`^\\s*(\\d+[.)]\\s+)?\\*\\*\\s*${OTHER_NAMES}\\b`, "i");
const OTHER_HEADING = new RegExp(`^(\\d+[.)]\\s+)?(\\*\\*|__)?\\s*${OTHER_NAMES}\\b`, "i");
const HEADING = /^\s*(#{1,6})\s+(.*)$/;
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.+)$/;
const strip = (s: string) => s.replace(/\*\*|__|`/g, "").replace(/\[(\d+)\]/g, "").replace(/\s+/g, " ").trim();
// A detail under an angle's own line: "*Concept:* a deep dive [5]." → "Concept: a deep dive."
const detail = (s: string) => strip(s).replace(/(?<![*\w])\*(?!\s)([^*]+?)(?<!\s)\*(?![*\w])/g, "$1").replace(/\s+([.,;:!?])/g, "$1");

// "Angle 1: Title", "Idea 2 — Title", "Option 3) Title". The mark after the
// number is required: "Video 10 tips for…" is a sentence, not a label.
const LABEL = /^(?:angle|idea|video idea|video|option)\s*#?\d{1,2}\s*(?:[:.)\-–—]\s*(.*))?$/i;
const BOLD_LEAD = /^(?:\*\*|__)(.+?)(?:\*\*|__)\s*[:\-–—]?\s*(.*)$/;

/**
 * An angle's own line, read from a line that is not a list item:
 * a labelled one ("**Angle 1: Title** — why", "**Angle 1:** Title",
 * "Angle 1: Title"), or `bold` for a bare bold line ("**Title**"), which is
 * only a title when the section has at least two of them.
 */
function ownLine(raw: string): { title: string; rest: string } | "bold" | null {
  const t = raw.trim();
  const b = t.match(BOLD_LEAD);
  const head = (b ? b[1] : t).trim();
  const rest = b ? b[2].trim() : "";
  const l = head.match(LABEL);
  if (l) {
    const named = (l[1] ?? "").trim();
    if (named) return { title: named, rest };
    return rest ? { title: rest, rest: "" } : null;
  }
  // "**Why it works:**" labels what follows it; it is nobody's title.
  return b && !rest && !/:\s*$/.test(head) && !/:\s*$/.test(t) ? "bold" : null;
}

type Line = { raw: string } & (
  | { kind: "title"; title: string; rest: string; heading: boolean }
  | { kind: "bold"; title: string }
  | { kind: "item"; indent: number; text: string }
  | { kind: "text" });

export function anglesFromReport(markdown: string | null | undefined, max = 8): ReportAngle[] {
  if (!markdown) return [];
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((l) => SECTION.test(l) && (/^\s*#/.test(l) || /\*\*[^*]*suggested angles[^*]*\*\*/i.test(l)));
  if (start < 0) return [];
  // Under a heading, a DEEPER heading is one angle's own; under a bold label any heading is the next section.
  const level = lines[start].match(HEADING)?.[1].length ?? 0;

  const body: Line[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) continue;
    if (OTHER_SECTION.test(line)) break;
    const h = line.match(HEADING);
    if (h) {
      if (!level || h[1].length <= level || OTHER_HEADING.test(h[2].trim())) break;
      const own = ownLine(h[2]);
      body.push(own && own !== "bold"
        ? { raw: line, kind: "title", ...own, heading: true }
        : { raw: line, kind: "title", title: h[2].trim().replace(/:\s*$/, ""), rest: "", heading: true });
      continue;
    }
    const m = line.match(ITEM);
    if (m) { body.push({ raw: line, kind: "item", indent: m[1].length, text: m[3].trim() }); continue; }
    const own = ownLine(line);
    if (own === "bold") body.push({ raw: line, kind: "bold", title: line.trim().match(BOLD_LEAD)![1].trim() });
    else if (own) body.push({ raw: line, kind: "title", ...own, heading: false });
    else body.push({ raw: line, kind: "text" });
  }

  // Blocks, or a list? An angle's own line has to come before the first item.
  const firstItem = body.findIndex((l) => l.kind === "item");
  const before = (i: number) => i >= 0 && (firstItem < 0 || i < firstItem);
  const labelled = before(body.findIndex((l) => l.kind === "title"));
  const bolds = body.filter((l) => l.kind === "bold").length >= 2 && before(body.findIndex((l) => l.kind === "bold"));

  const out: ReportAngle[] = [];
  if (labelled || bolds) {
    let cur: ReportAngle | null = null;
    for (const l of body) {
      const own = l.kind === "title" ? l : !labelled && l.kind === "bold" ? { title: l.title, rest: "" } : null;
      if (own) {
        if (out.length >= max) break;
        const title = cleanTitle(strip(own.title), 200);
        cur = title ? { title, angle: detail(own.rest).slice(0, 500) } : null;
        if (cur) out.push(cur);
        continue;
      }
      if (cur) cur.angle = detail(`${cur.angle} ${l.kind === "item" ? l.text : l.raw}`).slice(0, 500);
    }
    return out;
  }

  let baseIndent: number | null = null;
  for (const l of body) {
    // An angle's own line AFTER the list began: a heading ends the section as it always did, the rest is a plain line.
    if (l.kind === "title" && l.heading) break;
    if (l.kind !== "item") {
      // A continuation line belongs to the angle above it.
      if (out.length) out[out.length - 1].angle = strip(`${out[out.length - 1].angle} ${l.raw}`).slice(0, 500);
      continue;
    }
    if (baseIndent === null) baseIndent = l.indent;
    if (l.indent > baseIndent && out.length) {
      out[out.length - 1].angle = strip(`${out[out.length - 1].angle} ${l.text}`).slice(0, 500);
      continue;
    }
    const text = l.text;
    // "**Title** — why", "“Title”: why", "Title — why", or just "Title".
    const split = text.match(/^\*\*(.+?)\*\*\s*[:\-–—]?\s*(.*)$/) ?? text.match(/^[“"](.+?)[”"]\s*[:\-–—]?\s*(.*)$/) ?? text.match(/^(.+?)\s+[–—-]\s+(.+)$/) ?? text.match(/^([^:]{4,140}):\s+(.+)$/);
    const title = cleanTitle(strip(split ? split[1] : text), 200);
    if (!title) continue;
    out.push({ title, angle: split ? strip(split[2]).slice(0, 500) : "" });
    if (out.length >= max) break;
  }
  return out;
}
