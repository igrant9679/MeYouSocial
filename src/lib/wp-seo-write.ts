import { decodeEntities } from "@/lib/html-safety";
import {
  buildSeoMeta, OWN_ADDRESS, SEO_FIELD_LABELS, SEO_PLUGIN_LABELS, verifySeoMeta,
  type FieldMap, type SeoFieldOutcome, type SeoPlugin, type SeoValues,
} from "@/lib/seo-plugins";
import { wpReadPost, wpUpdatePostMeta, type WpCredentials } from "@/lib/wordpress";

/**
 * Send an article's SEO fields to the site's SEO plugin and say what it kept (roadmap step 5, 2026-12-26).
 *
 * Yoast and Squirrly (through Publisher's helper plugin) take them with the post itself. Rank Math, SEOPress and
 * All in One SEO ignore the post's `meta` and each has an address of its own, read in their source:
 * - Rank Math: POST /rankmath/v1/updateMeta. ⚠ It never says what it kept, and a field the WordPress user isn't
 *   allowed to change is skipped in silence, so its fields are `took`, never "stored"; the live page is the check
 *   (`lib/live-head.ts`). ⚠ Never send `permalink`: it would change the article's address.
 * - SEOPress: four addresses under /seopress/v1/posts/<id>/, each read back.
 * - All in One SEO: POST /aioseo/v1/post, read back. ⚠ Before 5.0.6 a field left out was RESET (noindex, schema,
 *   the share picture's kind…), so the post's settings are read first and sent back whole with ours changed, as its
 *   own editor does. When they can't be read nothing is sent.
 *
 * Nothing here throws. `npm run eval:seo-write` runs it against stand-in sites.
 */

export type SeoWriteResult = {
  /** Why nothing (or not everything) was sent, in the site's words; null when every call was taken. */
  error: string | null;
  outcomes: SeoFieldOutcome[];
  /** true: the plugin took the fields and has no way to say what it kept (Rank Math). */
  took: boolean;
  /** false: the site didn't let Publisher read the fields back. */
  read: boolean;
};

type Call = { ok: true; body: unknown } | { ok: false; status: number; detail: string };

async function call(c: WpCredentials, method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<Call> {
  try {
    const res = await fetch(`${c.baseUrl.replace(/\/+$/, "")}/wp-json${path}`, {
      method,
      headers: {
        Authorization: "Basic " + Buffer.from(`${c.username}:${c.appPassword}`).toString("base64"),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    let json: unknown = null;
    try { json = JSON.parse(text); } catch { /* not JSON: judged below */ }
    if (!res.ok) {
      const j = json as { code?: string; message?: string; code_message?: string } | null;
      return { ok: false, status: res.status, detail: `HTTP ${res.status}${j?.message || j?.code_message ? `: ${j.message ?? j.code_message}` : ""}`.slice(0, 200) };
    }
    if (json === null || typeof json !== "object") return { ok: false, status: res.status, detail: "the site's answer wasn't readable" };
    return { ok: true, body: json };
  } catch (e) {
    return { ok: false, status: 0, detail: e instanceof Error ? e.message.slice(0, 200) : "the site didn't answer" };
  }
}

/** A refusal in words: a missing address means the plugin isn't running there. */
function refusal(plugin: SeoPlugin, r: { status: number; detail: string }): string {
  const label = SEO_PLUGIN_LABELS[plugin];
  if (r.status === 404) return `the site has no ${label} address, so ${label} isn't active there, its setup isn't finished, or it is too old (${r.detail})`;
  if (r.status === 401 || r.status === 403) return `${label} doesn't let the connected WordPress user change SEO settings (${r.detail})`;
  return `${label} didn't take them (${r.detail})`;
}

/** Same words: plugins store "&" as "&amp;" and squeeze spaces, which a reader never sees. */
export function sameWords(a: string, b: string): boolean {
  const n = (s: string) => decodeEntities(s).replace(/\s+/g, " ").trim();
  return n(a) === n(b);
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Judge each field sent against what the plugin says it holds. A field not read is never "stored". */
function judge(map: FieldMap, values: SeoValues, stored: Record<string, unknown>): SeoFieldOutcome[] {
  return verifySeoMeta(map, values, stored).map((o) => ({ ...o, accepted: o.stored !== null && sameWords(o.stored, o.sent) }));
}

/** A picture's number in the site's media library, by its address — null when it isn't there or the site didn't say. */
async function mediaIdOf(c: WpCredentials, url: string): Promise<number | null> {
  const file = decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() ?? "").replace(/\.[a-z0-9]+$/i, "").replace(/-scaled$/, "");
  if (!file) return null;
  const r = await call(c, "GET", `/wp/v2/media?per_page=50&_fields=id,source_url&search=${encodeURIComponent(file)}`);
  const hit = r.ok && Array.isArray(r.body) ? r.body.map(obj).find((m) => m.source_url === url) : null;
  return typeof hit?.id === "number" ? hit.id : null;
}

async function writeRankMath(c: WpCredentials, id: number, map: FieldMap, values: SeoValues): Promise<SeoWriteResult> {
  const meta: Record<string, string | number> = buildSeoMeta(map, values);
  // Rank Math prints a post's share picture from this number and ignores the address (its opengraph/class-image.php).
  const media = values.ogImage && map.ogImage === "rank_math_facebook_image" ? await mediaIdOf(c, values.ogImage) : null;
  if (media) meta.rank_math_facebook_image_id = media;
  const r = await call(c, "POST", "/rankmath/v1/updateMeta", { objectID: id, objectType: "post", meta });
  return { error: r.ok ? null : refusal("rankmath", r), outcomes: judge(map, values, {}), took: r.ok, read: false };
}

/** SEOPress keeps the seven in four places; the first two are what search shows, so a refusal there is the one named. */
type SeoPressPart = { path: string; send: Record<string, string>; read: (b: unknown) => Record<string, unknown> };
const SEOPRESS_PARTS: SeoPressPart[] = ((): SeoPressPart[] => {
  const list = (b: unknown) => Object.fromEntries((Array.isArray(b) ? b : []).map(obj).filter((x) => typeof x.key === "string").map((x) => [x.key as string, x.value]));
  return [
    { path: "title-description-metas", send: { _seopress_titles_title: "title", _seopress_titles_desc: "description" }, read: (b: unknown) => ({ _seopress_titles_title: obj(b).title, _seopress_titles_desc: obj(b).description }) },
    { path: "meta-robot-settings", send: { _seopress_robots_canonical: "_seopress_robots_canonical" }, read: list },
    { path: "social-settings", send: { _seopress_social_fb_title: "_seopress_social_fb_title", _seopress_social_fb_desc: "_seopress_social_fb_desc", _seopress_social_fb_img: "_seopress_social_fb_img" }, read: list },
    { path: "target-keywords", send: { _seopress_analysis_target_kw: "_seopress_analysis_target_kw" }, read: (b: unknown) => ({ _seopress_analysis_target_kw: Array.isArray(obj(b).value) ? (obj(b).value as unknown[]).join(",") : obj(b).value }) },
  ];
})();

async function writeSeoPress(c: WpCredentials, id: number, map: FieldMap, values: SeoValues): Promise<SeoWriteResult> {
  const meta = buildSeoMeta(map, values);
  const parts = SEOPRESS_PARTS.map((p) => ({ ...p, body: Object.fromEntries(Object.entries(p.send).filter(([k]) => meta[k]).map(([k, name]) => [name, meta[k]])) })).filter((p) => Object.keys(p.body).length);
  const done = await Promise.all(parts.map(async (p) => {
    const at = `/seopress/v1/posts/${id}/${p.path}`;
    const put = await call(c, "PUT", at, p.body);
    const got = put.ok ? await call(c, "GET", at) : null;
    return { put, stored: got?.ok ? p.read(got.body) : null };
  }));
  const refused = done.find((d) => !d.put.ok)?.put;
  // Spaces after commas are dropped when SEOPress stores the keywords.
  const kw = "_seopress_analysis_target_kw";
  const stored: Record<string, unknown> = Object.assign({}, ...done.map((d) => d.stored ?? {}));
  const commas = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean).join(",");
  const outcomes = judge(map, values, stored).map((o) => (o.key === kw && o.stored !== null ? { ...o, accepted: sameWords(commas(o.stored), commas(o.sent)) } : o));
  return { error: refused && !refused.ok ? refusal("seopress", refused) : null, outcomes, took: false, read: done.every((d) => !d.put.ok || d.stored !== null) };
}

/** All in One SEO's settings for the post, with ours in place of the seven — the shape its editor sends. */
export function aioseoBody(current: Record<string, unknown>, id: number, values: SeoValues): Record<string, unknown> {
  const body: Record<string, unknown> = { ...current, id };
  if (values.title) body.title = values.title;
  if (values.description) body.description = values.description;
  if (values.canonical) body.canonicalUrl = values.canonical;
  if (values.ogTitle) body.og_title = values.ogTitle;
  if (values.ogDescription) body.og_description = values.ogDescription;
  if (values.ogImage) Object.assign(body, { og_image_type: "custom_image", og_image_custom_url: values.ogImage });
  if (values.focusKeyword) {
    // The keyword's old home, and since 5.0 a column of its own.
    const kp = obj(current.keyphrases);
    body.keyphrases = { ...kp, focus: { ...obj(kp.focus), keyphrase: values.focusKeyword } };
    if ("focus_keyword" in current) body.focus_keyword = values.focusKeyword;
  }
  return body;
}

const aioseoStored = (post: Record<string, unknown>): Record<string, unknown> => ({
  ...post,
  focus_keyword: post.focus_keyword || obj(obj(post.keyphrases).focus).keyphrase,
  og_image_custom_url: post.og_image_type === "custom_image" ? post.og_image_custom_url : null,
});

async function writeAioseo(c: WpCredentials, id: number, map: FieldMap, given: SeoValues): Promise<SeoWriteResult> {
  // It scores one focus keyword; Publisher's may be several, parted by commas, and the first is the main one.
  const values = given.focusKeyword ? { ...given, focusKeyword: given.focusKeyword.split(",").map((x) => x.trim()).find(Boolean) } : given;
  const none = (error: string): SeoWriteResult => ({ error, outcomes: judge(map, values, {}), took: false, read: true });
  const readPost = async () => {
    const r = await call(c, "GET", `/aioseo/v1/post?postId=${id}`);
    const post = r.ok ? obj(obj(obj(r.body).data).currentPost) : {};
    return { r, post: Object.keys(post).length ? post : null };
  };
  const before = await readPost();
  if (!before.r.ok) return none(refusal("aioseo", before.r));
  if (!before.post) return none("All in One SEO didn't show the post's settings, so nothing was sent (older versions clear what isn't sent back)");
  const put = await call(c, "POST", "/aioseo/v1/post", aioseoBody(before.post, id, values));
  if (!put.ok) return none(refusal("aioseo", put));
  if (obj(put.body).success === false) return none(refusal("aioseo", { status: 200, detail: String(obj(put.body).message ?? "it said no") }));
  const after = await readPost();
  return { error: null, outcomes: judge(map, values, after.post ? aioseoStored(after.post) : {}), took: false, read: !!after.post };
}

/** A post's SEO fields, sent to a plugin that has its own address. Only for `OWN_ADDRESS` plugins. */
export async function writeAtOwnAddress(c: WpCredentials, id: number, plugin: SeoPlugin, map: FieldMap, values: SeoValues): Promise<SeoWriteResult> {
  if (!Object.keys(buildSeoMeta(map, values)).length) return { error: null, outcomes: [], took: false, read: true };
  if (plugin === "rankmath") return writeRankMath(c, id, map, values);
  if (plugin === "seopress") return writeSeoPress(c, id, map, values);
  if (plugin === "aioseo") return writeAioseo(c, id, map, values);
  throw new Error(`${plugin} has no address of its own`);
}

/** The same for a post already on the site, whichever plugin it runs: what Re-send SEO fields does. */
export async function sendSeoFields(c: WpCredentials, id: number, plugin: SeoPlugin, map: FieldMap, values: SeoValues): Promise<SeoWriteResult> {
  if (OWN_ADDRESS.has(plugin)) return writeAtOwnAddress(c, id, plugin, map, values);
  const sent = await wpUpdatePostMeta(c, id, buildSeoMeta(map, values));
  if (!sent.ok) {
    // `rest_invalid_param` on meta keys = no plugin registered them = the plugin isn't installed (or is outdated).
    const unregistered = /rest_invalid_param|not one of/i.test(sent.detail ?? "");
    const why = unregistered
      ? `the site refused the ${SEO_PLUGIN_LABELS[plugin]} fields, which usually means it isn't installed or is outdated there (${sent.detail})`
      : `the site didn't take them (${sent.detail ?? "no detail"})`;
    return { error: why, outcomes: verifySeoMeta(map, values, null), took: false, read: true };
  }
  const back = await wpReadPost(c, id);
  return { error: null, outcomes: verifySeoMeta(map, values, back?.meta ?? null), took: false, read: !!back };
}

/** One sentence on how a send went, for the button that did it. `ok` only when nothing needs a look. */
export function seoWriteSentence(plugin: SeoPlugin, r: SeoWriteResult): { ok: boolean; message: string; landed: number } {
  const label = SEO_PLUGIN_LABELS[plugin];
  const n = r.outcomes.length;
  const landed = r.took ? n : r.outcomes.filter((o) => o.accepted).length;
  const fields = (k: number) => `${k} field${k === 1 ? "" : "s"}`;
  if (r.error && !landed) return { ok: false, landed, message: `Not sent: ${r.error}.` };
  if (r.took) return { ok: true, landed, message: `Sent ${fields(n)}. ${label} took them but can't say what it kept, so the live page is the check.` };
  if (!r.read && landed < n) return { ok: false, landed, message: `Sent ${fields(n)}, but the site didn't let Publisher read them back, so nobody knows which it kept.` };
  if (landed === n) return { ok: true, landed, message: `Sent. The site kept all ${fields(n)}.` };
  const lost = r.outcomes.filter((o) => !o.accepted).map((o) => SEO_FIELD_LABELS[o.field]).join(", ");
  if (!landed) return { ok: false, landed, message: `The site kept none of the ${fields(n)}: is ${label} active and up to date there?` };
  return { ok: false, landed, message: `The site kept ${landed} of ${fields(n)}. Not kept: ${lost}.${r.error ? ` The reason given: ${r.error}.` : ""}` };
}
