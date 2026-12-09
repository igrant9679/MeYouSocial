import type { MetadataRoute } from "next";
import { PRODUCT, PRODUCT_SHORT, PRODUCT_TAGLINE } from "@/lib/product";

// Web app manifest — drives Android Chrome's "Add to Home Screen" experience
// and the iOS standalone display once added. Next auto-injects the manifest
// link tag and serves this at /manifest.webmanifest.

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: PRODUCT,
    short_name: PRODUCT_SHORT,
    description: PRODUCT_TAGLINE,
    start_url: "/",
    display: "standalone",
    background_color: "#0F1218",
    theme_color: "#E5482F",
    // Addresses that exist: app/icon.tsx makes /icon/16, /icon/32 and /icon/48
    // (a bare /icon is a 404 since it emits three sizes), app/apple-icon.tsx the
    // full-bleed 180 a phone may mask, and `npm run make:icons` the 1024 PNG an
    // installed app takes for its large icon and splash screen.
    icons: [
      { src: "/icon/32",                       sizes: "32x32",     type: "image/png" },
      { src: "/icon/48",                       sizes: "48x48",     type: "image/png" },
      { src: "/apple-icon",                    sizes: "180x180",   type: "image/png", purpose: "maskable" },
      { src: "/apple-icon",                    sizes: "180x180",   type: "image/png" },
      { src: "/brand/publisher-mark-1024.png", sizes: "1024x1024", type: "image/png" },
    ],
  };
}
