// What a post's pictures show, against a real database (2026-12-31): kept with the file, only by the workspace that owns
// it, matched to each upload by its place, and shown in the preview and to a client. Everything is made up.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/picture-words-db-eval.mts   (npm run eval:picture-words-db)
//
// ⚠ It writes and deletes its own workspaces — never point it at production. It refuses a URL that isn't localhost.
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
const { db } = await import("../src/lib/db");
const { formWords, keepWords, wordsOf } = await import("../src/lib/social/picture-words-data");
const { previewPostsFor } = await import("../src/lib/social/post-preview-data");
const { clientPost } = await import("../src/lib/social/client-post");

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)?.slice(0, 500)}`}`); }
};
const tag = Date.now().toString(36);
const ws = await db.workspace.create({ data: { name: `Picture words ${tag}` } });
const other = await db.workspace.create({ data: { name: `Picture words other ${tag}` } });
const [a, b, theirs, old] = ["a", "b", "theirs", "old"].map((n) => `pw-${tag}-${n}.jpg`);
try {
  for (const key of [a, b]) await db.storedObject.create({ data: { key, workspaceId: ws.id, contentType: "image/jpeg" } });
  await db.storedObject.create({ data: { key: theirs, workspaceId: other.id, altText: "Their words" } });
  // A file from before owners were recorded: only Media knows it.
  await db.mediaItem.create({ data: { workspaceId: ws.id, key: old, name: "old.jpg" } });

  const from = formWords(JSON.stringify({ stored: { [old]: "An old oven" }, files: { media: ["", "A loaf on a board"], media_FACEBOOK: ["Never uploaded"] } }), { media: [a, b] });
  check("each upload gets the words typed for it, by its place; a file that wasn't stored gets none", JSON.stringify(from) === JSON.stringify([{ key: old, words: "An old oven" }, { key: b, words: "A loaf on a board" }]), from);
  check("kept, and said to be new", await keepWords(ws.id, from));
  const kept = await wordsOf(ws.id, [a, b, old]);
  check("read back: the described ones only", kept.get(b) === "A loaf on a board" && kept.get(old) === "An old oven" && !kept.has(a), [...kept]);
  check("the same again changes nothing", !(await keepWords(ws.id, from)));
  check("⚠ another workspace's picture is neither read nor changed", !(await keepWords(ws.id, [{ key: theirs, words: "Ours now" }])) && !(await wordsOf(ws.id, [theirs])).size && (await wordsOf(other.id, [theirs])).get(theirs) === "Their words");
  check("a key nobody has makes no row", !(await keepWords(ws.id, [{ key: `pw-${tag}-none.jpg`, words: "x" }])) && (await db.storedObject.count({ where: { key: `pw-${tag}-none.jpg` } })) === 0);

  const post = await db.socialPost.create({
    data: { workspaceId: ws.id, text: "Bread today", mediaKeys: JSON.stringify([a, b]), status: "draft", approval: "pending", targets: { create: [{ provider: "facebook", accountId: "fb" }, { provider: "linkedin", accountId: "li", mediaKeys: JSON.stringify([old]) }] } },
    include: { targets: true, campaign: true },
  });
  const shown = await previewPostsFor(post);
  const of = (p: string) => shown.find((x) => x.provider === p)?.media.map((m) => m.alt ?? null);
  check("the preview has each picture's words, and a network's own picture its own", JSON.stringify([of("facebook"), of("linkedin")]) === JSON.stringify([[null, "A loaf on a board"], ["An old oven"]]), [of("facebook"), of("linkedin")]);
  const seen = await clientPost({ kind: "post-approval", targetKey: post.id, workspaceId: ws.id } as Parameters<typeof clientPost>[0]);
  check("a client who approves the post is told what is read out", seen?.files.find((f) => f.key === b)?.words === "A loaf on a board" && seen.files.find((f) => f.key === a)?.words === null, seen?.files);
  check("emptied: nothing is kept, and that is a change", (await keepWords(ws.id, [{ key: b, words: " " }])) && !(await wordsOf(ws.id, [b])).size);
} finally {
  await db.storedObject.deleteMany({ where: { key: { startsWith: `pw-${tag}-` } } });
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
}
console.log(`picture words on a database: ${pass} passed, ${fail} failed`);
await db.$disconnect();
process.exit(fail ? 1 : 0);
