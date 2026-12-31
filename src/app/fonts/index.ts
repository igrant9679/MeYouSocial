import localFont from "next/font/local";

/**
 * The app's two faces, kept here so a build never asks Google for them: on 2026-12-31 a passing fault there failed a build
 * of code that built a minute later. The files are the ones Google serves, one for each range of letters; the browser
 * fetches a range only when a page uses it. Both are under the SIL Open Font License (OFL.txt).
 *
 * ⚠ next/font reads these calls at build time: every value stays a literal, and each range is a family of its own, joined
 * in the order of the --font-* tokens in globals.css. Only Latin is preloaded.
 */
const jakarta = localFont({
  src: "./jakarta-latin.woff2", weight: "400 800",
  variable: "--font-jakarta", display: "swap", adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" }],
});
const jakartaLatinExt = localFont({
  src: "./jakarta-latin-ext.woff2", weight: "400 800",
  variable: "--font-jakarta-latin-ext", display: "swap", adjustFontFallback: false, preload: false,
  declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" }],
});
const jakartaVietnamese = localFont({
  src: "./jakarta-vietnamese.woff2", weight: "400 800",
  variable: "--font-jakarta-vietnamese", display: "swap", adjustFontFallback: false, preload: false,
  declarations: [{ prop: "unicode-range", value: "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB" }],
});
const jakartaCyrillicExt = localFont({
  src: "./jakarta-cyrillic-ext.woff2", weight: "400 800",
  variable: "--font-jakarta-cyrillic-ext", display: "swap", adjustFontFallback: false, preload: false,
  declarations: [{ prop: "unicode-range", value: "U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F" }],
});
const plexMono = localFont({
  src: [{ path: "./plex-mono-400-latin.woff2", weight: "400" }, { path: "./plex-mono-600-latin.woff2", weight: "600" }],
  variable: "--font-plex-mono", display: "swap", adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" }],
});
const plexMonoLatinExt = localFont({
  src: [{ path: "./plex-mono-400-latin-ext.woff2", weight: "400" }, { path: "./plex-mono-600-latin-ext.woff2", weight: "600" }],
  variable: "--font-plex-mono-latin-ext", display: "swap", adjustFontFallback: false, preload: false,
  declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" }],
});
const plexMonoVietnamese = localFont({
  src: [{ path: "./plex-mono-400-vietnamese.woff2", weight: "400" }, { path: "./plex-mono-600-vietnamese.woff2", weight: "600" }],
  variable: "--font-plex-mono-vietnamese", display: "swap", adjustFontFallback: false, preload: false,
  declarations: [{ prop: "unicode-range", value: "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB" }],
});
const plexMonoCyrillic = localFont({
  src: [{ path: "./plex-mono-400-cyrillic.woff2", weight: "400" }, { path: "./plex-mono-600-cyrillic.woff2", weight: "600" }],
  variable: "--font-plex-mono-cyrillic", display: "swap", adjustFontFallback: false, preload: false,
  declarations: [{ prop: "unicode-range", value: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" }],
});
const plexMonoCyrillicExt = localFont({
  src: [{ path: "./plex-mono-400-cyrillic-ext.woff2", weight: "400" }, { path: "./plex-mono-600-cyrillic-ext.woff2", weight: "600" }],
  variable: "--font-plex-mono-cyrillic-ext", display: "swap", adjustFontFallback: false, preload: false,
  declarations: [{ prop: "unicode-range", value: "U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F" }],
});
const plexMonoPi = localFont({
  src: [{ path: "./plex-mono-400-pi.woff2", weight: "400" }, { path: "./plex-mono-600-pi.woff2", weight: "600" }],
  variable: "--font-plex-mono-pi", display: "swap", adjustFontFallback: false, preload: false,
  declarations: [{ prop: "unicode-range", value: "U+2000-2001, U+2004-2008, U+200A, U+23B8-23BD, U+2500-259F" }],
});

/** The classes that put every --font-* variable on <html>. */
export const fontVariables = [jakarta, jakartaLatinExt, jakartaVietnamese, jakartaCyrillicExt, plexMono, plexMonoLatinExt, plexMonoVietnamese, plexMonoCyrillic, plexMonoCyrillicExt, plexMonoPi].map((f) => f.variable).join(" ");
