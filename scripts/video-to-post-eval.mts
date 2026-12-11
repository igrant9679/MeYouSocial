// Use in a post (2026-12-11, the owner's "Yes, build it" after asking where the video for social posts was): a
// finished render or branded short joins Media and opens Compose with it attached.
//
//   npx tsx scripts/video-to-post-eval.mts        (npm run eval:video-to-post)
//
// Pure functions from src/lib/video-to-post.ts (which file is the whole video, or why there is none; the Media name
// and type; Compose's note and address; where a refusal lands) and the Renders row's `post` control in
// src/lib/video-tabs-view.ts. Exit 1 on any failure. Made-up data only.

// VIDEO_TO_POST_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/video-to-post") = await import(process.env.VIDEO_TO_POST_MODULE ?? "../src/lib/video-to-post");
const { renderVideoForPost, brandedShortForPost, mediaNameFor, contentTypeFor, postNote, composeHref, postBack } = V;
const { renderControls } = await import("../src/lib/video-tabs-view");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const scene = (n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ prompt: `Scene ${i + 1}`, seconds: 6, text: null, outputUrl: `/uploads/scene${i}.mp4`, status: "done" })));
const board = (o: Partial<Parameters<typeof renderVideoForPost>[0]> = {}) => ({
  status: "done", provider: "google", scenes: scene(3), assembledUrl: null, storedUrl: "/uploads/scene0.mp4", assemblyStatus: null, ...o,
});
const reason = (p: ReturnType<typeof renderVideoForPost>) => (p.ok ? "" : p.reason);

// ── Which file of a render is the whole video ───────────────────────────────
const cut = renderVideoForPost(board({ assembledUrl: "/api/files/gdrive%3Aabc123", assemblyStatus: "done" }));
check("an assembled board posts its cut (a Drive key, decoded)", cut.ok && cut.key === "gdrive:abc123" && cut.which === "cut", cut);
const unjoined = renderVideoForPost(board());
check("a board of three scenes, not assembled, is NOT its first scene's clip", !unjoined.ok, unjoined);
check("…and says to assemble it first", /Assemble full video/.test(reason(unjoined)), unjoined);
check("a board being assembled says to try again shortly", /still being joined/.test(reason(renderVideoForPost(board({ assemblyStatus: "assembling" })))));
const failedJoin = renderVideoForPost(board({ assemblyStatus: "failed" }));
check("a board whose assembly failed still points at Assemble", !failedJoin.ok && /Assemble/.test(reason(failedJoin)), failedJoin);
check("an assembled cut only at an outside address isn't ours to post", !renderVideoForPost(board({ assembledUrl: "https://example.com/cut.mp4" })).ok);

const single = renderVideoForPost(board({ scenes: scene(1), storedUrl: "/uploads/AbC_123-x.mp4" }));
check("a one-scene render posts its stored clip", single.ok && single.key === "AbC_123-x.mp4" && single.which === "clip", single);
const noBoard = renderVideoForPost(board({ scenes: "[]", storedUrl: "/api/files/gdrive%3Aone" }));
check("a render with no storyboard posts its stored clip", noBoard.ok && noBoard.key === "gdrive:one", noBoard);
check("unreadable scenes JSON counts as one clip", renderVideoForPost(board({ scenes: "not json", storedUrl: "/uploads/k.mp4" })).ok);
const oneJoined = renderVideoForPost(board({ scenes: scene(1), storedUrl: "/uploads/clip.mp4", assembledUrl: "/uploads/cut.mp4" }));
check("a one-scene render with a cut posts the cut", oneJoined.ok && oneJoined.key === "cut.mp4", oneJoined);
const googleOnly = renderVideoForPost(board({ scenes: scene(1), storedUrl: null }));
check("a clip only at Google's address can't be posted, and says why", !googleOnly.ok && /Google's address/.test(reason(googleOnly)), googleOnly);

for (const status of ["queued", "rendering", "failed"]) {
  const p = renderVideoForPost(board({ status, assembledUrl: "/uploads/cut.mp4" }));
  check(`a ${status} render isn't posted, even with a file`, !p.ok && /isn't finished/.test(reason(p)), p);
}
const mock = renderVideoForPost(board({ provider: "mock", scenes: scene(1), storedUrl: "/uploads/sample.mp4" }));
check("the mock's sample film is never posted", !mock.ok && /sample film/.test(reason(mock)), mock);

// ── Branded shorts ──────────────────────────────────────────────────────────
const short = brandedShortForPost({ status: "done", storedUrl: "/api/files/gdrive%3Ashort" });
check("a stored branded short posts", short.ok && short.key === "gdrive:short" && short.which === "short", short);
const heygen = brandedShortForPost({ status: "done", storedUrl: null });
check("a branded short only at HeyGen's address can't be posted", !heygen.ok && /HeyGen/.test(heygen.ok ? "" : heygen.reason), heygen);
check("a branded short still rendering isn't posted", !brandedShortForPost({ status: "rendering", storedUrl: null }).ok);
check("a failed branded short isn't posted", !brandedShortForPost({ status: "failed", storedUrl: "/uploads/x.mp4" }).ok);

// ── What Media records ──────────────────────────────────────────────────────
check("the Media name is the title, spaces tidied", mediaNameFor("  Turning   impact\ninto funding ") === "Turning impact into funding");
check("no title is named Video", mediaNameFor("") === "Video" && mediaNameFor(null) === "Video" && mediaNameFor("   ") === "Video");
check("a long title is cut at 200", mediaNameFor("x".repeat(300)).length === 200);
check("WebM bytes are video/webm, MP4 and MOV video/mp4", contentTypeFor("webm") === "video/webm" && contentTypeFor("mp4") === "video/mp4");

// ── What Compose says ───────────────────────────────────────────────────────
const vertical = postNote({ title: "Grant season", durationSec: 19.6, width: 720, height: 1280 });
check("the note names the video and its length", vertical.includes("“Grant season”") && vertical.includes("(20 s)"), vertical);
check("the note says how it becomes a Reel", /Reel under Facebook/.test(vertical) && /Instagram makes a video a Reel/.test(vertical), vertical);
check("a vertical video gets no landscape warning", !/landscape/.test(vertical), vertical);
const wide = postNote({ title: "Wide", durationSec: 8, width: 1280, height: 720 });
check("a landscape video is told Reels are vertical", /landscape/.test(wide) && /feed post/.test(wide), wide);
check("an unmeasured video falls back to its aspect", /landscape/.test(postNote({ title: "A", durationSec: null, width: null, height: null, aspect: "16:9" })));
check("an unmeasured 9:16 video gets no warning", !/landscape/.test(postNote({ title: "A", durationSec: null, width: null, height: null, aspect: "9:16" })));
check("no length is said when none was measured", !/\(\d+ s\)/.test(postNote({ title: "A", durationSec: null, width: 720, height: 1280 })));
const square = postNote({ title: "Sq", durationSec: 6, width: 1080, height: 1080 });
check("a square video gets no landscape warning", !/landscape/.test(square), square);

const href = composeHref("cm1abc", vertical);
const u = new URL(href, "https://example.test");
check("Compose opens with the Media item", u.pathname === "/social/compose" && u.searchParams.getAll("media").join() === "cm1abc", href);
check("the note arrives whole as Compose's message", u.searchParams.get("ok") === vertical);

// ── Where a refusal lands ───────────────────────────────────────────────────
const why = "Its scenes are separate clips & more";
const fromRender = new URL(postBack("render", { renderId: "cmrender1" }, why), "https://example.test");
check("from a render's page, back to it with the reason", fromRender.pathname === "/videos/cmrender1" && fromRender.searchParams.get("flashErr") === why, fromRender.href);
const fromArticle = new URL(postBack("article", { blogPostId: "cmpost1" }, why), "https://example.test");
check("from an article, back to its Going out group", fromArticle.pathname === "/blog/cmpost1" && fromArticle.searchParams.get("open") === "going" && fromArticle.searchParams.get("flashErr") === why, fromArticle.href);
check("from the list, back to the list", postBack("list", { renderId: "cmrender1" }, why).startsWith("/videos?flashErr="));
check("an id that isn't an id goes to the list", postBack("render", { renderId: "../admin" }, why).startsWith("/videos?") && postBack("article", { blogPostId: "a/b" }, why).startsWith("/videos?"));
check("an unknown origin goes to the list", postBack("elsewhere", { renderId: "cmrender1" }, why).startsWith("/videos?"));
check("an article refusal with no article goes to the list", postBack("article", { blogPostId: null }, why).startsWith("/videos?"));

// ── The Renders row ─────────────────────────────────────────────────────────
const editor = { admin: false, editor: true };
const doneRow = renderControls({ status: "done", hasVideo: true, postable: true }, editor, false);
check("an editor's finished, postable row has Use in a post under ⋯", doneRow.menu.includes("post") && doneRow.button === "watch", doneRow);
check("a viewer never gets it", !renderControls({ status: "done", hasVideo: true, postable: true }, { admin: false, editor: false }, false).menu.includes("post"));
check("a row that isn't postable doesn't get it", !renderControls({ status: "done", hasVideo: true, postable: false }, editor, false).menu.includes("post"));
check("an unfinished row doesn't get it", !renderControls({ status: "rendering", hasVideo: false, postable: true }, editor, false).menu.includes("post"));
check("rows that never say postable read as before", JSON.stringify(renderControls({ status: "done", hasVideo: true }, editor, true)) === JSON.stringify({ button: "watch", menu: ["storyboard", "topic"] }), renderControls({ status: "done", hasVideo: true }, editor, true));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
