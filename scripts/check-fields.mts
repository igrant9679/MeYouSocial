// Prebuild check: a form field can be seen (2026-12-14, the owner's "Make Publisher's form fields visible in
// light mode").
//
// Tailwind's reset takes the outline, padding and background off every input, dropdown and text area. Most of the
// app's fields never put them back, so in light mode a box to type in looked like plain text on a white card. The
// base rule in globals.css gives every field the same outline; a field's own classes still win over it.
//
// Refused here:
// - the base rule missing, or without its outline;
// - a field that takes the outline off (`border-0`) and is not on the list below, with who draws it instead;
// - `border-none`, or `bg-transparent` with neither `border-0` nor a border of its own: the base rule's padding or
//   outline would land inside a box that already has one. `border-0` is the one way to opt out.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../src");
// file → how many of its fields are bare, and what shows where to type instead
const BARE: Record<string, [number, string]> = {
  "app/(app)/channels/[id]/scripts/page.tsx": [1, "the label round it has the outline and the search icon"],
  "app/(app)/help/HelpClient.tsx": [1, "the search card round it has the outline"],
  "app/(app)/production/wiki/[id]/page.tsx": [1, "the page's title, edited in place; a line shows on hover and focus"],
  "components/ChannelSwitcher.tsx": [1, "the header's switcher: the name and its arrow"],
  "components/CommandPalette.tsx": [1, "the search window's own first line"],
  "components/PostListToolbar.tsx": [1, "the label round it has the outline and the search icon"],
  "components/WorkspaceSwitcher.tsx": [1, "the header's switcher: the name and its arrow"],
};
const NOT_BOXES = new Set(["hidden", "checkbox", "radio", "range", "file", "color", "submit", "button", "reset", "image"]);
const problems: string[] = [];

const css = readFileSync(path.join(root, "app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = css.match(/@layer base \{\s*input:not\(([^)]*)\),\s*select:not\(\.border-0\),\s*textarea:not\(\.border-0\) \{([^}]*)\}/);
if (!rule) problems.push("app/globals.css: the base rule for input, select and textarea is gone (@layer base, all three, each :not(.border-0))");
else {
  if (!/\.border-0/.test(rule[1])) problems.push("app/globals.css: the base rule no longer leaves `border-0` inputs alone");
  for (const need of ["border: 1px solid", "padding:", "background-color:"]) if (!rule[2].includes(need)) problems.push(`app/globals.css: the base rule for fields has no \`${need}\``);
}

const found: Record<string, number> = {};
let fields = 0;
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith(".tsx")) read(p);
  }
};
function read(file: string) {
  const rel = path.relative(root, file).replace(/\\/g, "/");
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (n: ts.Node) => {
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && ["input", "select", "textarea"].includes(n.tagName.getText(src))) {
      const attr = (name: string) => n.attributes.properties.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText(src) === name)?.initializer?.getText(src) ?? "";
      const type = attr("type").replace(/["'{}]/g, "");
      if (!NOT_BOXES.has(type)) {
        fields++;
        const words = attr("className").split(/[\s"'`{}]+/);
        const at = `${rel}:${src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1}`;
        if (words.includes("border-none")) problems.push(`${at}  border-none on a field — write border-0, which the base rule leaves alone`);
        if (words.includes("border-0")) found[rel] = (found[rel] ?? 0) + 1;
        else if (words.includes("bg-transparent") && !words.includes("border")) problems.push(`${at}  bg-transparent without border-0 — the base outline would be drawn inside the box round it`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
}
walk(root);

for (const [rel, n] of Object.entries(found)) {
  const allowed = BARE[rel]?.[0] ?? 0;
  if (n !== allowed) problems.push(`${rel}: ${n} field(s) without an outline, ${allowed} on the list in scripts/check-fields.mts — take border-0 off, or add it there with what shows where to type`);
}
for (const rel of Object.keys(BARE)) if (!found[rel]) problems.push(`${rel}: on the list in scripts/check-fields.mts, but has no bare field any more — take it off the list`);

if (problems.length) {
  console.error(`check-fields: ${problems.length} problem(s):\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`check-fields: ${fields} form fields have an outline, ${Object.values(found).reduce((a, b) => a + b, 0)} of them drawn by the box round them.`);
