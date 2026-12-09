import { ImageResponse } from "next/og";
import { MARK_DOT, MARK_P, MARK_COLOUR, MARK_TILE, MARK_VIEWBOX, MARK_WHITE } from "@/lib/brand-mark";

// Browser-tab favicon — the MeYouSocial Publisher mark (the owner's P on the
// app's coral, lib/brand-mark.ts). The tile fills the icon: the owner's files leave a thin
// clear margin round it, which in a tab only makes the mark smaller. Emitted at
// three exact sizes so the browser never has to downscale; app/favicon.ico
// carries the same three for browsers that ask for /favicon.ico.

export function generateImageMetadata() {
  return [
    { id: "16", size: { width: 16, height: 16 }, contentType: "image/png" },
    { id: "32", size: { width: 32, height: 32 }, contentType: "image/png" },
    { id: "48", size: { width: 48, height: 48 }, contentType: "image/png" },
  ];
}

export default async function Icon({ id }: { id: Promise<string> }) {
  const px = Number(await id);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        <svg width={px} height={px} viewBox={MARK_VIEWBOX}>
          <rect {...MARK_TILE} fill={MARK_COLOUR} />
          <path d={MARK_P} fill={MARK_WHITE} fillRule="evenodd" />
          <rect {...MARK_DOT} fill={MARK_WHITE} />
        </svg>
      </div>
    ),
    { width: px, height: px }
  );
}
