import { MARK_DOT, MARK_P, MARK_COLOUR, MARK_TILE, MARK_VIEWBOX, MARK_WHITE } from "@/lib/brand-mark";
import { PRODUCT } from "@/lib/product";

/**
 * The MeYouSocial Publisher mark — a white P with a square full stop on a coral
 * tile (the owner's logo, 9 December 2026; the shapes live in lib/brand-mark.ts).
 * Server-safe plain SVG; pass `size` for the rendered box.
 */
export function BrandLogo({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox={MARK_VIEWBOX} role="img" aria-label={PRODUCT} className={className}>
      <rect {...MARK_TILE} fill={MARK_COLOUR} />
      <path d={MARK_P} fill={MARK_WHITE} fillRule="evenodd" />
      <rect {...MARK_DOT} fill={MARK_WHITE} />
    </svg>
  );
}
