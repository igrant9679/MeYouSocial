import { requireRole } from "@/lib/acl";
import { cleanNotes, NOTES_FILE_MAX, NOTES_MAX } from "@/lib/article-notes-text";
import { contentProblem, formatBytes, refusalFor, uploadKind } from "@/lib/documents/kinds";
import { readDocumentBytes } from "@/lib/documents/read";

export const dynamic = "force-dynamic";

const say = (body: { text: string; note?: string } | { problem: string }) => Response.json(body, { headers: { "cache-control": "private, no-store" } });

/** "Add a file" in an article's notes box: a transcript or document read into words the person sees before anything is kept. The file itself is stored nowhere, and no AI reads it. */
export async function POST(req: Request) {
  await requireRole("EDITOR");
  const file = await req.formData().then((f) => f.get("file")).catch(() => null);
  if (!(file instanceof File) || !file.size) return say({ problem: "No file arrived. Try again." });
  const name = file.name.slice(0, 80);
  if (file.size > NOTES_FILE_MAX) return say({ problem: `${name} is ${formatBytes(file.size)}; up to ${formatBytes(NOTES_FILE_MAX)} can be read here. Paste the part you need.` });
  // Captions are text, whatever the browser calls them.
  const captions = /\.(vtt|srt)$/i.test(file.name);
  const kind = captions ? "text" : uploadKind(file.name, file.type)?.kind;
  if (!kind || kind === "image") return say({ problem: kind ? `${name} is a picture, which has no words to copy. Paste the text instead.` : refusalFor(file.name, file.type).replace(/ — the assistant can't watch or listen to them.*$/, ". Add its transcript instead.").replace("PDF, Word (.docx), text, Markdown, CSV, JSON and images (JPEG, PNG, GIF, WebP) can.", "PDF, Word (.docx), text and caption files (.vtt, .srt) can.") });
  const bytes = Buffer.from(await file.arrayBuffer());
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
  const wrong = wide && kind === "text" ? null : contentProblem(kind, bytes.subarray(0, 8192), name);
  if (wrong) return say({ problem: wrong });

  let text: string;
  if (kind === "text") text = bytes.toString(wide ? "utf16le" : "utf8");
  else {
    const r = await readDocumentBytes(kind, bytes);
    if (!r.ok) return say({ problem: r.reason === "encrypted" ? `${name} is protected by a password. Take the password off, or paste the text.` : `${name} couldn't be read. Paste the text instead.` });
    text = r.text;
  }
  const notes = cleanNotes(text);
  if (notes.length < 20) return say({ problem: kind === "pdf" ? `${name} has no words that can be copied: it looks like a scan. Paste the text instead.` : `There are no words in ${name}.` });
  return say(notes.length > NOTES_MAX ? { text: notes.slice(0, NOTES_MAX), note: `${name} is long: only its first 17,000 words or so are in the box.` } : { text: notes });
}
