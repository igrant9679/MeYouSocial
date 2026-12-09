/**
 * The MeYouSocial Publisher mark: a white P with a square full stop on a
 * rounded tile. The owner's logo files (9 December 2026) were drawn on a 32-unit
 * grid, the tile from 1 to 31 with corners of 7; these shapes are that grid —
 * drawn at 1000 px they match the owner's 1000 px icon pixel for pixel. The
 * files' tile was teal; it is the app's own coral here (the owner's "Feel free
 * to make any changes to the logo even color changes"), so the mark sits with
 * the coral buttons and stands out on the light and the dark theme alike.
 * Every drawing of the mark reads from here — the app's logo
 * (components/BrandLogo.tsx), the tab icons (app/icon.tsx), the home-screen
 * icon (app/apple-icon.tsx) and app/favicon.ico and public/brand/publisher-mark.* (made by `npm run make:icons`).
 *
 * Plain data, no JSX, so next/og (which has no CSS variables) and the server
 * components can both use it.
 */

/** The tile's colour: the app's brand coral (globals.css `--brand`). */
export const MARK_COLOUR = "#E5482F";
export const MARK_WHITE = "#FFFFFF";

/** The view box that is exactly the tile, so the tile fills the drawing. */
export const MARK_VIEWBOX = "1 1 30 30";

/** The tile: a rounded square. */
export const MARK_TILE = { x: 1, y: 1, width: 30, height: 30, rx: 7 } as const;

/** The P with its counter cut out (fill-rule evenodd). */
export const MARK_P =
  "M9.5 7H18.5A6 6 0 0 1 24.5 13V13.375A6 6 0 0 1 18.5 19.375H14.5V23.25A1.75 1.75 0 0 1 12.75 25H11.25A1.75 1.75 0 0 1 9.5 23.25Z" +
  "M14.5 11.5H18.125A1.5 1.5 0 0 1 19.625 13V13.375A1.5 1.5 0 0 1 18.125 14.875H14.5Z";

/** The full stop: a rounded square sitting on the P's baseline. */
export const MARK_DOT = { x: 18.75, y: 21, width: 4, height: 4, rx: 1.125 } as const;

/**
 * The mark as an SVG document, for files made outside React (scripts/make-icons.mts).
 * `square` draws the tile without rounded corners, for a home-screen icon the
 * phone rounds itself.
 */
export function markSvg(px: number, { square = false }: { square?: boolean } = {}): string {
  const t = MARK_TILE;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="${MARK_VIEWBOX}">` +
    `<rect x="${t.x}" y="${t.y}" width="${t.width}" height="${t.height}" rx="${square ? 0 : t.rx}" fill="${MARK_COLOUR}"/>` +
    `<path fill="${MARK_WHITE}" fill-rule="evenodd" d="${MARK_P}"/>` +
    `<rect x="${MARK_DOT.x}" y="${MARK_DOT.y}" width="${MARK_DOT.width}" height="${MARK_DOT.height}" rx="${MARK_DOT.rx}" fill="${MARK_WHITE}"/>` +
    `</svg>`
  );
}
