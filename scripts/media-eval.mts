// Media as one screen (2026-12-09, the owner's "Build Media" after the mock-up).
//
//   npx tsx scripts/media-eval.mts        (npm run eval:media)
//
// Pure functions from src/lib/social/media-view.ts: the address read back and written (one picture open, the upload
// unfolded or not), the only `back` a Media action accepts, "No name yet" for a name that is only the storage address,
// the facts line under a video, the counts that say how much of the library is shown, the ticked bar's words, and
// what the screen offers for a picture against the old tile's controls — a redesign moves functions; it adds and
// removes none. Exit 1 on any failure.

import { formatSeconds } from "../src/lib/media-probe";

// MEDIA_VIEW_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/social/media-view") = await import(process.env.MEDIA_VIEW_MODULE ?? "../src/lib/social/media-view");
const {
  MEDIA_PATH, SHOWN, POST_TAKES, NO_STATE, readState, mediaHref, mediaReturn, kindOf, nameFor, altFor, clock, factsLine,
  tileLabel, countLine, shownNote, composeHref, bulkLine, bulkNote, openOf, addOpen, pictureParts,
} = V;
type MediaState = import("../src/lib/social/media-view").MediaState;
type MediaLike = import("../src/lib/social/media-view").MediaLike;
type PicturePart = import("../src/lib/social/media-view").PicturePart;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const spOf = (href: string) => Object.fromEntries(new URL(href, "http://x").searchParams);

// Made-up pictures (no customer data): one named upload, one Compose upload named after its Drive key, one on local
// storage named after its key's last part, one video measured, one video whose length couldn't be read.
const named: MediaLike = { id: "m1", key: "ws1/abc123-card.png", name: "Holiday card", description: "A red card with a candle", contentType: "image/png", durationSec: null, width: null, height: null };
const drive: MediaLike = { id: "m2", key: "gdrive:1AbCdEf", name: "gdrive:1AbCdEf", description: null, contentType: "image/jpeg", durationSec: null, width: null, height: null };
const local: MediaLike = { id: "m3", key: "ws1/9f8e7d.webp", name: "9f8e7d.webp", description: null, contentType: "image/webp", durationSec: null, width: null, height: null };
const clip: MediaLike = { id: "m4", key: "ws1/clip.mp4", name: "Launch clip", description: null, contentType: "video/mp4", durationSec: 32.4, width: 1080, height: 1920 };
const unread: MediaLike = { id: "m5", key: "ws1/odd.webm", name: "odd.webm", description: null, contentType: "video/webm", durationSec: null, width: null, height: null };

// ── The address ──────────────────────────────────────────────────────────────────────────────────────────────
check("nothing in the address: nothing open, the upload folded", same(readState({}), NO_STATE));
check("an id opens that picture", readState({ open: "cm9x2abc" }).open === "cm9x2abc");
check("an id with other characters opens nothing", readState({ open: "../x" }).open === null && readState({ open: "a b" }).open === null && readState({ open: "x".repeat(65) }).open === null);
check("the id is trimmed", readState({ open: "  cm1  " }).open === "cm1");
check("add=1 unfolds the upload, anything else doesn't", readState({ add: "1" }).add && !readState({ add: "yes" }).add && !readState({ add: "0" }).add);
check("a repeated key takes the first", readState({ open: ["a1", "b2"] }).open === "a1");
check("the plain view is the bare path", mediaHref(NO_STATE) === MEDIA_PATH && MEDIA_PATH === "/social/media");
check("open, then add", mediaHref({ open: "m1", add: true }) === "/social/media?open=m1&add=1");
check("a patch closes the picture and keeps the rest", mediaHref({ open: "m1", add: true }, { open: null }) === "/social/media?add=1");
for (const s of [NO_STATE, { open: "m1", add: false }, { open: null, add: true }, { open: "z_9-Q", add: true }] as MediaState[]) {
  check(`read back what was written: ${JSON.stringify(s)}`, same(readState(spOf(mediaHref(s))), s), readState(spOf(mediaHref(s))));
}

// ── Where an action comes back to ────────────────────────────────────────────────────────────────────────────
check("back to the bare page with the answer", mediaReturn("/social/media", "ok", "Saved.") === "/social/media?ok=Saved.");
check("back to the open picture", mediaReturn("/social/media?open=m1", "ok", "Saved.") === "/social/media?open=m1&ok=Saved.");
check("an old answer and a delete's flash are left behind", mediaReturn("/social/media?open=m1&ok=Old&err=Old&flash=x&flashErr=y", "err", "No.") === "/social/media?open=m1&err=No.");
check("a finished upload folds the form away", mediaReturn("/social/media?add=1&open=m1", "ok", "Added.", ["add"]) === "/social/media?open=m1&ok=Added.");
check("…and a refused one keeps it open", mediaReturn("/social/media?add=1", "err", "Too big.") === "/social/media?add=1&err=Too+big.");
for (const bad of ["/social/media-x", "/social/mediax?open=1", "//evil.example/social/media", "https://evil.example/social/media", "/social/compose", "", "/social/media/../compose"]) {
  check(`refused: ${JSON.stringify(bad)}`, mediaReturn(bad, "ok", "x") === null, mediaReturn(bad, "ok", "x"));
}
check("refused: not a string", mediaReturn(undefined, "ok", "x") === null && mediaReturn(["/social/media"], "ok", "x") === null);
check("a #part of the address is left behind", mediaReturn("/social/media?open=m1#tile", "ok", "Saved.") === "/social/media?open=m1&ok=Saved.");
check("the answer is cut at 300 characters", (new URL(mediaReturn("/social/media", "ok", "a".repeat(400))!, "http://x").searchParams.get("ok") ?? "").length === 300);

// ── One picture ──────────────────────────────────────────────────────────────────────────────────────────────
check("a video/ type is a video", kindOf("video/mp4") === "video" && kindOf("video/quicktime") === "video");
check("everything else is drawn as an image, as before", kindOf("image/png") === "image" && kindOf(null) === "image" && kindOf(undefined) === "image" && kindOf("application/videox") === "image");
check("a name a person gave is the name", nameFor(named) === "Holiday card" && nameFor(clip) === "Launch clip");
check("a name that is the Drive key is no name", nameFor(drive) === null);
check("a name that is the key's last part is no name", nameFor(local) === null);
check("a blank name is no name", nameFor({ key: "k1", name: "   " }) === null);
check("a file's own name stays (it differs from its key)", nameFor({ key: "ws1/abc123-photo.png", name: "photo.png" }) === "photo.png");
check("the name is trimmed", nameFor({ key: "k1", name: "  Card  " }) === "Card");
check("alt: the description first", altFor(named) === "A red card with a candle");
check("alt: else the name", altFor(clip) === "Launch clip");
check("alt: never the storage address", altFor(drive) === "A picture with no name or description yet" && altFor(local) === "A picture with no name or description yet");
check("alt: a video says it is one", altFor({ ...drive, contentType: "video/mp4" }) === "A video with no name or description yet");
check("alt: a blank description doesn't count", altFor({ ...named, description: "  " }) === "Holiday card");
let clocksAgree = true;
for (const s of [0, 0.4, 0.5, 1, 59.4, 59.5, 60, 61, 599.6, 3599, 3600, 4000.2]) if (clock(s) !== formatSeconds(s)) clocksAgree = false;
check("lengths are written as Media always wrote them", clocksAgree);
check("an image's line says only that", factsLine(named) === "Image");
check("a video's line: its length and frame size", factsLine(clip) === "Video · 0:32 · 1080×1920", factsLine(clip));
check("a video whose length wasn't read says so", factsLine(unread) === "Video · length not read", factsLine(unread));
check("a size needs both sides", factsLine({ ...clip, height: null }) === "Video · 0:32" && factsLine({ ...clip, width: 0 }) === "Video · 0:32");
check("a zero-second video is 0:00, not unread", factsLine({ ...clip, durationSec: 0, width: null }) === "Video · 0:00");
check("the tile's name: name, what it is, open", tileLabel(clip, true) === "Launch clip, Video · 0:32 · 1080×1920, open" && tileLabel(drive, false) === "No name yet, Image");

// ── The library ──────────────────────────────────────────────────────────────────────────────────────────────
check("an empty library has no chip", countLine(0, 0) === null);
check("images only", countLine(15, 0) === "15 images · newest first" && countLine(1, 0) === "1 image · newest first");
check("videos only", countLine(0, 1) === "1 video · newest first" && countLine(0, 2) === "2 videos · newest first");
check("both", countLine(12, 3) === "12 images · 3 videos · newest first");
check("the page lists the newest 120, as it did", SHOWN === 120);
check("all shown: nothing to say", shownNote(15, 15) === null && shownNote(120, 120) === null);
check("more than shown: says how many", shownNote(120, 340) === "The newest 120 of 340 are shown.");
check("a new post takes 4, as Compose does", POST_TAKES === 4);
check("Use in a new post: Compose with the picture", composeHref(["m1"]) === "/social/compose?media=m1");
check("…the first 4, in order", composeHref(["a", "b", "c", "d", "e", "f"]) === "/social/compose?media=a&media=b&media=c&media=d");
check("…none: Compose itself", composeHref([]) === "/social/compose");
check("the bar counts", bulkLine(2) === "2 ticked");
check("the bar warns only when more are ticked than a post takes", bulkNote(4) === null && bulkNote(1) === null && bulkNote(5) === "A new post takes the first 4, in the order shown.");
check("nothing open", same(openOf(NO_STATE, [named], null), { item: null, missing: false }));
check("open from the list", openOf({ open: "m1", add: false }, [named, drive], null).item === named);
check("open from a lookup (older than the newest 120)", openOf({ open: "m4", add: false }, [named], clip).item === clip);
check("a lookup of another id doesn't open", same(openOf({ open: "m9", add: false }, [named], clip), { item: null, missing: true }));
check("not in this library: missing", same(openOf({ open: "m9", add: false }, [named], null), { item: null, missing: true }));
check("the upload: a viewer never sees it", !addOpen({ open: null, add: true }, 0, false) && !addOpen(NO_STATE, 0, false));
check("the upload: open on an empty library", addOpen(NO_STATE, 0, true));
check("the upload: open when asked", addOpen({ open: null, add: true }, 5, true));
check("the upload: folded otherwise", !addOpen(NO_STATE, 5, true));

// ── The old tile's controls, under the old conditions ────────────────────────────────────────────────────────
// Read off the old page (git 32c4f3f, src/app/(app)/social/media/page.tsx): every tile showed the image as a link to
// the full size, or the video with controls and its facts line; an editor got the name and description boxes, the
// "use" tick (for the "Use in a new post" form above the grid), Save and Delete; a viewer the description or name.
const OLD: Record<string, PicturePart[]> = {
  "editor image": ["full-size", "name-edit", "desc-edit", "tick", "use", "save", "delete"],
  "editor video": ["player", "name-edit", "desc-edit", "tick", "use", "save", "delete"],
  "viewer image": ["full-size", "read-only"],
  "viewer video": ["player", "read-only"],
};
for (const editor of [true, false]) {
  for (const kind of ["image", "video"] as const) {
    const label = `${editor ? "editor" : "viewer"} ${kind}`;
    const now = [...pictureParts(editor, kind)].sort();
    check(`a picture offers what the old tile did: ${label}`, same(now, [...OLD[label]].sort()), now);
  }
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
