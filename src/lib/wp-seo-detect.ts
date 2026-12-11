/**
 * Which SEO plugin the connected WordPress site really runs (2026-12-10).
 *
 * The Website page's "SEO plugin" is typed in by a person, and nothing checked
 * it: LSI Media's said Yoast SEO while its site runs Squirrly SEO, so every
 * publish sent Yoast's fields and WordPress kept none of them ("0 of 6
 * arrived") for weeks. Every active plugin registers a namespace in the site's
 * REST index, so the index says which SEO plugin is there, and whether
 * Publisher's helper plugin (wordpress/publisher-seo-fields) is installed —
 * which Squirrly needs, because it keeps its own fields where other apps can't
 * write them.
 *
 * Pure decisions here (`detectFromNamespaces`, `seoPluginAdvice`; `npm run
 * eval:seo-detect`); the one read is `readSeoDetection`. Nothing here touches
 * the database — `lib/wp-health.ts` stores the answer.
 */

import { SEO_PLUGIN_LABELS, type SeoPlugin } from "@/lib/seo-plugins";

/** Plugins a site can run; the first three are the ones Publisher can write to. */
export type DetectedPlugin = "yoast" | "rankmath" | "squirrly" | "aioseo" | "seopress";

/** A namespace each plugin registers in the REST index while it is active. */
const NAMESPACES: { ns: string; plugin: DetectedPlugin }[] = [
  { ns: "yoast/v1", plugin: "yoast" },
  { ns: "rankmath/v1", plugin: "rankmath" },
  { ns: "squirrly", plugin: "squirrly" },
  { ns: "squirrly/v1", plugin: "squirrly" },
  { ns: "aioseo/v1", plugin: "aioseo" },
  { ns: "seopress/v1", plugin: "seopress" },
];

export const DETECTED_LABELS: Record<DetectedPlugin, string> = {
  yoast: "Yoast SEO",
  rankmath: "Rank Math",
  squirrly: "Squirrly SEO",
  aioseo: "All in One SEO",
  seopress: "SEOPress",
};

/** The helper plugin's namespace and its status route (see wordpress/publisher-seo-fields). */
export const HELPER_NAMESPACE = "publisher-seo/v1";
/** Where the Website page offers the helper plugin (built by `npm run make:wp-helper`). */
export const HELPER_DOWNLOAD = "/downloads/publisher-seo-fields.zip";

export type SeoDetection = {
  at: string;
  /** In the order of NAMESPACES, each once. */
  plugins: DetectedPlugin[];
  /** null: the helper isn't installed. */
  helper: { version: string | null } | null;
  /** Set when the index couldn't be read: then `plugins` says nothing. */
  error: string | null;
};

const writable = (p: DetectedPlugin): p is Exclude<SeoPlugin, "none"> => p === "yoast" || p === "rankmath" || p === "squirrly";

/** The plugins and the helper an index's `namespaces` list shows. Anything that isn't a list of strings shows nothing. */
export function detectFromNamespaces(namespaces: unknown): { plugins: DetectedPlugin[]; helper: boolean } {
  const list = Array.isArray(namespaces) ? namespaces.filter((n): n is string => typeof n === "string") : [];
  const have = new Set(list.map((n) => n.trim().toLowerCase()));
  const plugins: DetectedPlugin[] = [];
  for (const { ns, plugin } of NAMESPACES) if (have.has(ns) && !plugins.includes(plugin)) plugins.push(plugin);
  return { plugins, helper: have.has(HELPER_NAMESPACE) };
}

/** Read a stored detection back; anything malformed reads as never checked. */
export function parseSeoDetection(raw: string | null | undefined): SeoDetection | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SeoDetection>;
    if (typeof v?.at !== "string") return null;
    const known = new Set<string>(Object.keys(DETECTED_LABELS));
    const plugins = Array.isArray(v.plugins) ? v.plugins.filter((p): p is DetectedPlugin => typeof p === "string" && known.has(p)) : [];
    const helper = v.helper && typeof v.helper === "object" ? { version: typeof v.helper.version === "string" ? v.helper.version.slice(0, 20) : null } : null;
    return { at: v.at, plugins, helper, error: typeof v.error === "string" ? v.error.slice(0, 200) : null };
  } catch {
    return null;
  }
}

export type SeoAdvice = {
  /** ok: what is chosen is on the site · warn: articles lose their SEO fields · none: a note. */
  tone: "ok" | "warn" | "none";
  /** One or two sentences, said to the person. */
  text: string;
  /** The plugin to choose instead, when there is one Publisher can write to. */
  choose: Exclude<SeoPlugin, "none"> | null;
  /** True when the fix is installing the helper plugin on the site. */
  needsHelper: boolean;
};

const names = (ps: DetectedPlugin[]) => {
  const ls = ps.map((p) => DETECTED_LABELS[p]);
  return ls.length <= 1 ? (ls[0] ?? "") : `${ls.slice(0, -1).join(", ")} and ${ls[ls.length - 1]}`;
};

/**
 * What to tell a person about the chosen SEO plugin, given what the site was
 * last seen running. null: never checked, or nothing worth saying (no plugin
 * chosen and none found).
 */
export function seoPluginAdvice(chosen: SeoPlugin, d: SeoDetection | null): SeoAdvice | null {
  if (!d) return null;
  if (d.error) return { tone: "none", text: `Publisher couldn't see which SEO plugin the site runs: ${d.error}`, choose: null, needsHelper: false };
  const found = d.plugins;
  const canWrite = found.filter(writable);
  if (chosen === "none") {
    if (canWrite.length) {
      return {
        tone: "warn",
        text: `The site runs ${names(found)}, but no SEO plugin is chosen here, so articles go without their SEO title and description. Choose ${DETECTED_LABELS[canWrite[0]]}.`,
        choose: canWrite[0], needsHelper: false,
      };
    }
    if (found.length) return { tone: "none", text: `The site runs ${names(found)}, which Publisher can't write to yet, so articles go without their SEO fields.`, choose: null, needsHelper: false };
    return null;
  }
  const label = SEO_PLUGIN_LABELS[chosen];
  if (found.includes(chosen)) {
    if (chosen !== "squirrly") return { tone: "ok", text: `The site runs ${label}.`, choose: null, needsHelper: false };
    return d.helper
      ? { tone: "ok", text: `The site runs Squirrly SEO, with Publisher's helper plugin${d.helper.version ? ` (version ${d.helper.version})` : ""}.`, choose: null, needsHelper: false }
      : {
        tone: "warn",
        text: "The site runs Squirrly SEO, which keeps its fields where Publisher can't write them, so WordPress drops the ones Publisher sends. Install Publisher's helper plugin on the site.",
        choose: null, needsHelper: true,
      };
  }
  if (canWrite.length) {
    return {
      tone: "warn",
      text: `The site runs ${names(found)}, not ${label}, so WordPress drops the fields Publisher sends. Choose ${DETECTED_LABELS[canWrite[0]]}.`,
      choose: canWrite[0], needsHelper: false,
    };
  }
  if (found.length) {
    return { tone: "warn", text: `The site runs ${names(found)}, not ${label}, and Publisher can't write to ${names(found)} yet, so WordPress drops the fields Publisher sends.`, choose: null, needsHelper: false };
  }
  return { tone: "warn", text: `Publisher can't find ${label} on the site, so WordPress drops the fields Publisher sends unless it is active there.`, choose: null, needsHelper: false };
}

type Creds = { baseUrl: string; username: string; appPassword: string };

/**
 * Read the site's REST index (only its namespaces) and, when the helper is
 * there, its version. Signed in as the connection, so an index closed to
 * strangers still answers. Never throws.
 */
export async function readSeoDetection(c: Creds): Promise<SeoDetection> {
  const at = new Date().toISOString();
  const base = c.baseUrl.replace(/\/+$/, "");
  const headers = { Authorization: "Basic " + Buffer.from(`${c.username}:${c.appPassword}`).toString("base64") };
  try {
    const res = await fetch(`${base}/wp-json/?_fields=namespaces`, { headers, signal: AbortSignal.timeout(15000), redirect: "follow" });
    if (!res.ok) return { at, plugins: [], helper: null, error: `the site's REST index answered HTTP ${res.status}` };
    const body = (await res.json().catch(() => null)) as { namespaces?: unknown } | null;
    if (!body || !Array.isArray(body.namespaces)) return { at, plugins: [], helper: null, error: "the site's REST index didn't list its plugins" };
    const { plugins, helper } = detectFromNamespaces(body.namespaces);
    let version: string | null = null;
    if (helper) {
      const s = await fetch(`${base}/wp-json/${HELPER_NAMESPACE}/status`, { headers, signal: AbortSignal.timeout(15000) }).catch(() => null);
      const sj = s?.ok ? ((await s.json().catch(() => null)) as { version?: unknown } | null) : null;
      version = typeof sj?.version === "string" ? sj.version.slice(0, 20) : null;
    }
    return { at, plugins, helper: helper ? { version } : null, error: null };
  } catch (e) {
    return { at, plugins: [], helper: null, error: e instanceof Error ? e.message.slice(0, 160) : "the site didn't answer" };
  }
}
