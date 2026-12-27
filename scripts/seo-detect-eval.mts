// Which SEO plugin the site runs, and Publisher's helper plugin for Squirrly (2026-12-10, the owner's "Yes, build both"
// after LSI Media's "0 of 6 arrived": its site runs Squirrly SEO while Publisher was set to Yoast).
//
//   npx tsx scripts/seo-detect-eval.mts        (npm run eval:seo-detect)
//
// Pure functions from src/lib/wp-seo-detect.ts (what a REST index's namespaces show, reading a stored answer back, what
// to tell a person about the plugin chosen) and src/lib/seo-plugins.ts (the field names a Website save keeps — a
// plugin switch never pins the old plugin's names), plus the files that must agree: the helper plugin's keys and the
// Squirrly map, the plugin's version in its header and its constant, and the downloadable zip and the plugin's source
// (`npm run make:wp-helper`). Exit 1 on any failure. Made-up data only.

import { readFileSync } from "node:fs";

// SEO_DETECT_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const D: typeof import("../src/lib/wp-seo-detect") = await import(process.env.SEO_DETECT_MODULE ?? "../src/lib/wp-seo-detect");
const { detectFromNamespaces, parseSeoDetection, seoPluginAdvice, HELPER_NAMESPACE, HELPER_DOWNLOAD } = D;
const { defaultFieldMap, overridesFromForm, effectiveFieldMap, SEO_FIELDS } = await import("../src/lib/seo-plugins");
const { reportRows } = await import("../src/lib/articles-tabs-view");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}
const at = "2026-12-10T12:00:00.000Z";
type Det = import("../src/lib/wp-seo-detect").SeoDetection;
const det = (plugins: Det["plugins"], helper: Det["helper"] = null, error: string | null = null): Det => ({ at, plugins, helper, error });

// ── What the namespaces show ────────────────────────────────────────────────
const typical = ["oembed/1.0", "redirection/v1", "wordfence/v1", "squirrly/v1", "squirrly", "save", "test", "get", "wp/v2", "wp-site-health/v1"];
check("a Squirrly site shows Squirrly once", JSON.stringify(detectFromNamespaces(typical)) === JSON.stringify({ plugins: ["squirrly"], helper: false }), detectFromNamespaces(typical));
check("Squirrly's older namespace alone still shows it", detectFromNamespaces(["squirrly"]).plugins.join() === "squirrly");
check("Squirrly's v1 namespace alone still shows it", detectFromNamespaces(["squirrly/v1"]).plugins.join() === "squirrly");
check("Yoast", detectFromNamespaces(["wp/v2", "yoast/v1"]).plugins.join() === "yoast");
check("Rank Math", detectFromNamespaces(["rankmath/v1", "wp/v2"]).plugins.join() === "rankmath");
check("All in One SEO", detectFromNamespaces(["aioseo/v1"]).plugins.join() === "aioseo");
check("SEOPress", detectFromNamespaces(["seopress/v1"]).plugins.join() === "seopress");
check("two plugins at once, in a fixed order", detectFromNamespaces(["rankmath/v1", "yoast/v1"]).plugins.join() === "yoast,rankmath", detectFromNamespaces(["rankmath/v1", "yoast/v1"]));
check("the helper is seen", detectFromNamespaces([...typical, HELPER_NAMESPACE]).helper === true);
check("case and spaces don't hide a namespace", detectFromNamespaces([" Yoast/V1 "]).plugins.join() === "yoast");
check("a lookalike isn't a plugin", detectFromNamespaces(["yoast-local/v1", "squirrly-pro", "rankmath"]).plugins.length === 0, detectFromNamespaces(["yoast-local/v1", "squirrly-pro", "rankmath"]));
check("a lookalike isn't the helper", detectFromNamespaces(["publisher-seo/v2", "publisher-seo"]).helper === false);
check("not a list shows nothing", JSON.stringify(detectFromNamespaces("yoast/v1")) === JSON.stringify({ plugins: [], helper: false }));
check("null shows nothing", detectFromNamespaces(null).plugins.length === 0);
check("non-strings in the list are skipped", detectFromNamespaces([1, null, "yoast/v1", { ns: "rankmath/v1" }]).plugins.join() === "yoast");
check("no plugins", detectFromNamespaces(["wp/v2", "oembed/1.0"]).plugins.length === 0);

// ── A stored answer read back ───────────────────────────────────────────────
check("nothing stored reads as never checked", parseSeoDetection(null) === null && parseSeoDetection("") === null);
check("broken JSON reads as never checked", parseSeoDetection("{nope") === null);
check("no date reads as never checked", parseSeoDetection(JSON.stringify({ plugins: ["yoast"] })) === null);
const round = det(["squirrly"], { version: "1.0.0" });
check("a stored answer reads back as it was", JSON.stringify(parseSeoDetection(JSON.stringify(round))) === JSON.stringify(round), parseSeoDetection(JSON.stringify(round)));
check("unknown plugin names are dropped", parseSeoDetection(JSON.stringify({ at, plugins: ["yoast", "wix", 3], helper: null, error: null }))?.plugins.join() === "yoast");
check("a helper without a version keeps null", parseSeoDetection(JSON.stringify({ at, plugins: [], helper: {}, error: null }))?.helper?.version === null);
check("no helper reads as none", parseSeoDetection(JSON.stringify({ at, plugins: [], helper: "yes", error: null }))?.helper === null);
check("a long error is cut", (parseSeoDetection(JSON.stringify({ at, plugins: [], helper: null, error: "x".repeat(500) }))?.error ?? "").length === 200);

// ── What a person is told ───────────────────────────────────────────────────
check("never checked: nothing said", seoPluginAdvice("yoast", null) === null);
const unread = seoPluginAdvice("yoast", det([], null, "the site's REST index answered HTTP 403"));
check("an unreadable index is a note, not a warning", unread?.tone === "none" && /couldn't see which SEO plugin/.test(unread.text) && /HTTP 403/.test(unread.text), unread);
check("an unreadable index proposes nothing", unread?.choose === null && unread?.needsHelper === false);

// LSI's case: Yoast chosen, Squirrly on the site.
const lsi = seoPluginAdvice("yoast", det(["squirrly"]));
check("Yoast chosen on a Squirrly site warns", lsi?.tone === "warn", lsi);
check("…names both", /Squirrly SEO, not Yoast SEO/.test(lsi?.text ?? ""), lsi?.text);
check("…says what happens", /WordPress drops the fields Publisher sends/.test(lsi?.text ?? ""));
check("…proposes Squirrly", lsi?.choose === "squirrly");
check("…the helper comes after the switch, not in the same breath", lsi?.needsHelper === false);

const sqNoHelper = seoPluginAdvice("squirrly", det(["squirrly"]));
check("Squirrly chosen, no helper: warn", sqNoHelper?.tone === "warn" && sqNoHelper.needsHelper === true, sqNoHelper);
check("…says why the helper is needed", /keeps its fields where Publisher can't write them/.test(sqNoHelper?.text ?? ""));
check("…proposes no other plugin", sqNoHelper?.choose === null);
const sqHelper = seoPluginAdvice("squirrly", det(["squirrly"], { version: "1.0.0" }));
check("Squirrly chosen with the helper: fine", sqHelper?.tone === "ok" && sqHelper.needsHelper === false, sqHelper);
check("…with its version", /version 1\.0\.0/.test(sqHelper?.text ?? ""));
check("a helper that didn't say its version is still fine", seoPluginAdvice("squirrly", det(["squirrly"], { version: null }))?.tone === "ok");
check("…and claims no version", !/version/.test(seoPluginAdvice("squirrly", det(["squirrly"], { version: null }))?.text ?? "version"));
check("the helper without Squirrly doesn't make Squirrly fine", seoPluginAdvice("squirrly", det([], { version: "1.0.0" }))?.tone === "warn");

check("Yoast on a Yoast site: fine", seoPluginAdvice("yoast", det(["yoast"]))?.tone === "ok");
check("Rank Math on a Rank Math site: fine", seoPluginAdvice("rankmath", det(["rankmath"]))?.tone === "ok");
check("chosen among two on the site: fine", seoPluginAdvice("rankmath", det(["yoast", "rankmath"]))?.tone === "ok");
const both = seoPluginAdvice("squirrly", det(["yoast", "rankmath"]));
check("two others on the site: both named", /Yoast SEO and Rank Math, not Squirrly SEO/.test(both?.text ?? ""), both?.text);
check("…proposes the first", both?.choose === "yoast");
const three = seoPluginAdvice("squirrly", det(["yoast", "rankmath", "aioseo"]));
check("three named with commas and 'and'", /Yoast SEO, Rank Math and All in One SEO/.test(three?.text ?? ""), three?.text);
const onlyOther = seoPluginAdvice("yoast", det(["aioseo"]));
check("All in One SEO on the site: choose it (written to since 2026-12-26)", onlyOther?.tone === "warn" && onlyOther.choose === "aioseo" && /Choose All in One SEO\./.test(onlyOther.text), onlyOther);
check("All in One SEO and SEOPress chosen where they run: fine", (["aioseo", "seopress"] as const).every((p) => seoPluginAdvice(p, det([p]))?.tone === "ok"));
check("two on the site: propose the first", seoPluginAdvice("yoast", det(["rankmath", "seopress"]))?.choose === "rankmath");
const gone = seoPluginAdvice("yoast", det([]));
check("chosen but nothing on the site: warn", gone?.tone === "warn" && /can't find Yoast SEO/.test(gone.text), gone);
check("…proposes nothing", gone?.choose === null && gone?.needsHelper === false);

check("none chosen, none on the site: nothing said", seoPluginAdvice("none", det([])) === null);
const noneButSq = seoPluginAdvice("none", det(["squirrly"]));
check("none chosen on a Squirrly site: warn and propose Squirrly", noneButSq?.tone === "warn" && noneButSq.choose === "squirrly", noneButSq);
check("…says what is lost", /go without their SEO title and description/.test(noneButSq?.text ?? ""));
const noneButOther = seoPluginAdvice("none", det(["seopress"]));
check("none chosen on a SEOPress site: warn and propose it", noneButOther?.tone === "warn" && noneButOther.choose === "seopress", noneButOther);
check("every advice text ends in a full stop", [lsi, sqNoHelper, sqHelper, both, onlyOther, gone, noneButSq, noneButOther, unread].every((a) => !a || /[.)]$/.test(a.text) || /HTTP \d+$/.test(a.text)), [lsi, sqNoHelper].map((a) => a?.text));

// ── The field names a save keeps ────────────────────────────────────────────
const yoastNames = defaultFieldMap("yoast");
const sqNames = defaultFieldMap("squirrly");
const switched = overridesFromForm("squirrly", { plugin: "yoast", overrides: "{}" }, yoastNames);
check("switching Yoast → Squirrly with Yoast's names still in the form keeps none of them", Object.keys(switched).length === 0, switched);
check("…so Squirrly's map is the helper's names", JSON.stringify(effectiveFieldMap("squirrly", JSON.stringify(switched))) === JSON.stringify(sqNames));
const edited = overridesFromForm("squirrly", { plugin: "yoast", overrides: "{}" }, { ...yoastNames, title: "_my_title" });
check("a name the person edited during the switch is kept", JSON.stringify(edited) === JSON.stringify({ title: "_my_title" }), edited);
const keptOverride = overridesFromForm("squirrly", { plugin: "yoast", overrides: JSON.stringify({ title: "_custom" }) }, { ...yoastNames, title: "_custom" });
check("the old plugin's own override, still shown, isn't carried to the new plugin", Object.keys(keptOverride).length === 0, keptOverride);
const same = overridesFromForm("yoast", { plugin: "yoast", overrides: JSON.stringify({ title: "_custom" }) }, { ...yoastNames, title: "_custom" });
check("same plugin: an override stays", JSON.stringify(same) === JSON.stringify({ title: "_custom" }), same);
check("same plugin: the built-in names aren't stored", Object.keys(overridesFromForm("yoast", { plugin: "yoast", overrides: null }, yoastNames)).length === 0);
check("blank names aren't stored", Object.keys(overridesFromForm("squirrly", { plugin: "squirrly", overrides: null }, { title: "  " })).length === 0);
check("names are trimmed and cut to 120", (overridesFromForm("none", { plugin: "none", overrides: null }, { title: `  ${"k".repeat(200)}  ` }).title ?? "").length === 120);
const toNone = overridesFromForm("none", { plugin: "squirrly", overrides: null }, sqNames);
check("switching to None with Squirrly's names shown maps nothing", Object.keys(toNone).length === 0, toNone);
const fromNone = overridesFromForm("yoast", { plugin: "none", overrides: JSON.stringify({ title: "_x" }) }, { title: "_x" });
check("switching from None drops None's own override that was only shown", Object.keys(fromNone).length === 0, fromNone);
check("the Squirrly map names every field", SEO_FIELDS.every((f) => (sqNames[f] ?? "").startsWith("_publisher_seo_")), sqNames);

// ── The last publish's SEO line ─────────────────────────────────────────────
const report = { seoAccepted: 0, seoSent: 6, seoUnverified: false, featured: "applied" as const, featuredError: null, inline: null, missedTerms: [], live: null };
const seoRow = (opts?: { seoPluginNeedsLook?: boolean }) => reportRows(report, opts)[0];
check("0 of 6 with the plugin needing a look points at How articles land", /How articles land says why/.test(seoRow({ seoPluginNeedsLook: true }).detail), seoRow({ seoPluginNeedsLook: true }));
check("0 of 6 otherwise says what it said", /Check the SEO plugin lets Publisher write its fields/.test(seoRow().detail), seoRow());
check("Rank Math took them: sent, with the live page as the check", /^SEO fields: 6 sent$/.test(reportRows({ ...report, seoTook: true })[0].what) && /live page is the check/.test(reportRows({ ...report, seoTook: true })[0].detail));
check("a refusal is said in the site's words", reportRows({ ...report, seoError: "the site has no SEOPress address" })[0].detail === "The site has no SEOPress address.");
check("all arrived ignores the flag", reportRows({ ...report, seoAccepted: 6 }, { seoPluginNeedsLook: true })[0].detail === "Every field sent is on the post.");

// ── The files that must agree ───────────────────────────────────────────────
// LF, as make-wp-helper packs it: a Windows checkout may have written CRLF.
const php = Buffer.from(readFileSync("wordpress/publisher-seo-fields/publisher-seo-fields.php", "utf8").replace(/\r\n/g, "\n"), "utf8");
const phpText = php.toString("utf8");
const keysBlock = /function publisher_seo_fields_keys\(\)\s*\{\s*return array\(([\s\S]*?)\);/.exec(phpText)?.[1] ?? "";
const phpKeys = Object.fromEntries([...keysBlock.matchAll(/'(\w+)'\s*=>\s*'([\w-]+)'/g)].map((m) => [m[1], m[2]]));
check("the plugin's keys are Publisher's Squirrly map", JSON.stringify(phpKeys) === JSON.stringify(sqNames), { phpKeys, sqNames });
const headerVersion = /^\s*\*\s*Version:\s*([\d.]+)\s*$/m.exec(phpText)?.[1];
const constVersion = /define\(\s*'PUBLISHER_SEO_FIELDS_VERSION',\s*'([\d.]+)'\s*\)/.exec(phpText)?.[1];
check("the header's version is the constant's", !!headerVersion && headerVersion === constVersion, { headerVersion, constVersion });
check("the status route is the namespace Publisher looks for", phpText.includes(`'${HELPER_NAMESPACE}'`));
check("the plugin opens with <?php and nothing before it", php.subarray(0, 5).toString() === "<?php");
check("the fields are writable only by who may edit the post", /current_user_can\(\s*'edit_post'/.test(phpText));
check("readers who can't edit the post don't get the fields in REST answers", /add_filter\(\s*'rest_prepare_post',\s*'publisher_seo_fields_hide_from_readers'/.test(phpText));
check("the filters change Squirrly only at priority 50", ["sq_title", "sq_description", "sq_canonical", "sq_open_graph", "sq_twitter_card"].every((f) => new RegExp(`add_filter\\(\\s*'${f}',\\s*'\\w+',\\s*50\\s*\\)`).test(phpText)));

/** The stored entries of a zip (method 0 only — make-wp-helper stores). */
function storedEntries(zip: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let i = 0;
  while (i + 30 <= zip.length && zip.readUInt32LE(i) === 0x04034b50) {
    const method = zip.readUInt16LE(i + 8);
    const size = zip.readUInt32LE(i + 18);
    const nameLen = zip.readUInt16LE(i + 26);
    const extraLen = zip.readUInt16LE(i + 28);
    const name = zip.subarray(i + 30, i + 30 + nameLen).toString("utf8");
    const start = i + 30 + nameLen + extraLen;
    if (method !== 0) throw new Error(`${name} is compressed`);
    out.set(name, zip.subarray(start, start + size));
    i = start + size;
  }
  return out;
}
let entries = new Map<string, Buffer>();
try {
  entries = storedEntries(readFileSync(`public${HELPER_DOWNLOAD}`));
} catch (e) {
  check(`the download exists at public${HELPER_DOWNLOAD}`, false, e instanceof Error ? e.message : e);
}
check("the zip holds the plugin in its own folder", entries.has("publisher-seo-fields/publisher-seo-fields.php"), [...entries.keys()]);
check("the zip's plugin is the source byte for byte (run npm run make:wp-helper)", Buffer.compare(entries.get("publisher-seo-fields/publisher-seo-fields.php") ?? Buffer.alloc(0), php) === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
