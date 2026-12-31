import type { Metadata } from "next";
import { fontVariables } from "@/app/fonts";
import "./globals.css";
import { getContentSize, getTheme } from "@/app/actions/theme";
import { SIZE_ZOOM } from "@/lib/ui-size";
import { PRODUCT, PRODUCT_TAGLINE } from "@/lib/product";

export const metadata: Metadata = {
  title: PRODUCT,
  description: PRODUCT_TAGLINE,
  // Drives the iOS Home Screen label + standalone (fullscreen) display when
  // someone uses Safari → Share → Add to Home Screen. The actual icon comes
  // from src/app/apple-icon.tsx.
  appleWebApp: {
    capable: true,
    title: PRODUCT,
    statusBarStyle: "black-translucent",
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Light/Dark/Auto theme. The cookie-set value drives a class on <html>;
  // CSS handles the actual palette swap in globals.css.
  const [theme, size] = await Promise.all([getTheme(), getContentSize()]);
  const zoom = SIZE_ZOOM[size];
  return (
    <html
      lang="en"
      data-theme={theme}
      className={`${fontVariables} h-full antialiased`}
    >
      {/* Content-size setting: zoom scales px-based utilities too, which a root
          font-size change would miss. 1 renders as no-op.
          ⚠ `--ui-zoom` must be set with it, never without: percentages and
          viewport units resolve against the UNZOOMED containing block, so every
          viewport-sized box needs the zoom divided back out. See the note at the
          top of globals.css — omitting this is what gave the page a horizontal
          scrollbar and cut the shell off below the fold. */}
      <body
        className="app-body flex flex-col"
        style={zoom !== 1 ? ({ zoom, "--ui-zoom": String(zoom) } as React.CSSProperties) : undefined}
      >
        {children}
      </body>
    </html>
  );
}
