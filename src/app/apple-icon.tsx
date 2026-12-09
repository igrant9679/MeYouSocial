import { ImageResponse } from "next/og";
import { MARK_DOT, MARK_P, MARK_COLOUR, MARK_TILE, MARK_VIEWBOX, MARK_WHITE } from "@/lib/brand-mark";

// iOS Home Screen icon — the MeYouSocial Publisher mark (the owner's P on the
// app's coral, lib/brand-mark.ts). iOS specifically looks for <link rel="apple-touch-icon">;
// Next auto-injects it for apple-icon.tsx. 180x180 is Apple's recommended size.
// The tile is drawn square and full-bleed because iOS rounds the corners itself
// (and Android masks the manifest's "maskable" copy); the P stays where it sits
// on the owner's tile, well inside either mask.

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: MARK_COLOUR }}>
        <svg width="180" height="180" viewBox={MARK_VIEWBOX}>
          <rect {...MARK_TILE} rx={0} fill={MARK_COLOUR} />
          <path d={MARK_P} fill={MARK_WHITE} fillRule="evenodd" />
          <rect {...MARK_DOT} fill={MARK_WHITE} />
        </svg>
      </div>
    ),
    { ...size }
  );
}
