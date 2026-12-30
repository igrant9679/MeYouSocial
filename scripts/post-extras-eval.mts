// Polls, a PDF on LinkedIn, collaborators and tagged people on Instagram (2026-12-30): what a form makes of them, what
// stops a send, what Zernio is sent on both versions of its API, and what people are shown. Pure: no database, no network.
//
//   npm run eval:post-extras

import { extrasLines, legFiles, needsNoPicture, pdfProblem, readPeople, readPoll } from "../src/lib/social/post-extras";
import { DOCUMENT_STORED, buildPlatformData, formatLabel, networkOptionsFromForm, readTargetOptions, type TargetOptions } from "../src/lib/social/platform-options";
import { legProblem } from "../src/lib/social/validate";
import { extrasFromFields, fieldsFromLegs, fitKept, NO_FIELDS, type KeptState } from "../src/lib/social/composer-keep";
import { clientVersions } from "../src/lib/social/client-media";
import { partsOf } from "../src/lib/social/brand-check";
import { platformOptionsFor, V2_OPTIONS } from "../src/lib/zernio/v2-shapes";
import { v2PostBody } from "../src/lib/zernio/v2";

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)?.slice(0, 500)}`}`); }
};
const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
const poll = (p: string, extra: Record<string, string | string[]> = {}) => ({ [`fields_${p}`]: "1", [`poll_${p}`]: "1", [`poll_choice_${p}`]: ["Yes", "", " No ", ""], [`poll_days_${p}`]: "3", ...extra });

// ── From the form ──
const li = networkOptionsFromForm(form(poll("LINKEDIN", { poll_question_LINKEDIN: " Do you  score blind? " })), "linkedin", "a");
check("a LinkedIn poll: question tidied, empty boxes left out", JSON.stringify(li.poll) === JSON.stringify({ question: "Do you score blind?", choices: ["Yes", "No"], days: 3 }), li.poll);
const x = networkOptionsFromForm(form(poll("TWITTER", { poll_question_TWITTER: "ignored" })), "twitter", "a");
check("an X poll has no question of its own", x.poll?.question === "" && x.poll.choices.length === 2, x.poll);
check("X has no 14 days: it falls back to 7", readPoll("twitter", { choices: ["a", "b"], days: 14 })?.days === 7 && readPoll("linkedin", { choices: ["a", "b"], days: 14 })?.days === 14);
check("no other network takes a poll", networkOptionsFromForm(form(poll("FACEBOOK")), "facebook", "a").poll === undefined && readPoll("threads", { choices: ["a", "b"] }) === null);
check("unticked: the poll goes", networkOptionsFromForm(form({ fields_LINKEDIN: "1" }), "linkedin", "a", li).poll === undefined);
check("a card that wasn't drawn leaves it alone", networkOptionsFromForm(form({}), "linkedin", "a", li).poll === li.poll);

const doc = { key: "ws/a.pdf", name: "Five ways.pdf", title: "Five ways" };
const stored = networkOptionsFromForm(form({ fields_LINKEDIN: "1", [DOCUMENT_STORED]: JSON.stringify([doc.key, doc.name]), linkedin_document_title: "" }), "linkedin", "a");
check("a stored PDF, titled by its file's name", JSON.stringify(stored.document) === JSON.stringify(doc), stored.document);
const kept = networkOptionsFromForm(form({ fields_LINKEDIN: "1", linkedin_document_keep: "1", linkedin_document_title: "New title" }), "linkedin", "a", { document: doc });
check("kept on an edit, with its new title", kept.document?.key === doc.key && kept.document.title === "New title", kept.document);
check("removed on an edit", networkOptionsFromForm(form({ fields_LINKEDIN: "1" }), "linkedin", "a", { document: doc }).document === undefined);
check("keeping one that was never there makes nothing", networkOptionsFromForm(form({ fields_LINKEDIN: "1", linkedin_document_keep: "1" }), "linkedin", "a").document === undefined);
check("only LinkedIn takes the PDF", networkOptionsFromForm(form({ fields_TWITTER: "1", [DOCUMENT_STORED]: JSON.stringify([doc.key, doc.name]) }), "twitter", "a").document === undefined);

check("usernames as people type them", JSON.stringify(readPeople("@Ann, bob_b\nhttps://www.instagram.com/c.d/?hl=en  @ann; @e")) === JSON.stringify(["ann", "bob_b", "c.d", "e"]), readPeople("@Ann, bob_b\nhttps://www.instagram.com/c.d/?hl=en  @ann; @e"));
check("a name with a space is kept, to be named as wrong", readPeople("Jane Doe").join() === "jane doe");
const ig = networkOptionsFromForm(form({ fields_INSTAGRAM: "1", instagram_collaborators: "@ann", instagram_tags: "@bob, @cy" }), "instagram", "a");
check("Instagram's people, with no Trial reel made of them", JSON.stringify(ig.instagram) === JSON.stringify({ collaborators: ["ann"], tags: ["bob", "cy"] }), ig.instagram);
check("a Trial reel keeps its people", networkOptionsFromForm(form({ fields_INSTAGRAM: "1", instagram_trial: "MANUAL", instagram_tags: "@bob" }), "instagram", "a").instagram?.trial === "MANUAL");
check("emptied boxes clear them", networkOptionsFromForm(form({ fields_INSTAGRAM: "1" }), "instagram", "a", ig).instagram === undefined);

// ── What stops a send ──
const leg = (provider: string, o: TargetOptions, post: { text?: string; media?: string[]; sub?: string } = {}) =>
  legProblem({ provider, text: null, mediaKeys: null, subFormat: post.sub ?? null, options: JSON.stringify(o) }, { text: post.text ?? "Do you score blind?", mediaKeys: JSON.stringify(post.media ?? []), videos: { "v.mp4": 200 } });
const ask = (choices: string[], question = "", days = 7) => ({ poll: { question, choices, days } });
check("a good poll goes", leg("linkedin", ask(["Yes", "No"])) === null && leg("twitter", ask(["Yes", "No"])) === null);
check("one choice is not a poll", /at least two choices/.test(leg("linkedin", ask(["Yes"])) ?? ""));
check("a choice past the network's length", /25 characters/.test(leg("twitter", ask(["Yes", "n".repeat(26)])) ?? "") && leg("linkedin", ask(["Yes", "n".repeat(30)])) === null);
check("two choices the same", /the same/.test(leg("twitter", ask(["Yes", "yes"])) ?? ""));
check("a first line too long to be LinkedIn's question", /takes 140/.test(leg("linkedin", ask(["Yes", "No"]), { text: "a".repeat(141) }) ?? "") && leg("linkedin", ask(["Yes", "No"], "Short?"), { text: "a".repeat(141) }) === null);
check("X with no text has no question", /shows the text above/.test(leg("twitter", ask(["Yes", "No"]), { text: "" }) ?? ""));
check("a poll is not a thread", /can't go out as a thread/.test(leg("twitter", { ...ask(["Yes", "No"]), thread: { split: "fit", number: true } }) ?? ""));
check("a poll or a PDF, not both", /not both/.test(leg("linkedin", { ...ask(["Yes", "No"]), document: doc }) ?? ""));
check("X's video rules don't bite a poll, which sends none", leg("twitter", ask(["Yes", "No"]), { media: ["v.mp4"] }) === null && leg("twitter", {}, { media: ["v.mp4"] }) !== null);
check("a wrong username is named", /“jane doe” isn't an Instagram username/.test(leg("instagram", { instagram: { collaborators: ["jane doe"] } }, { media: ["a.png"] }) ?? ""));
check("four collaborators are too many, 21 tags too", /takes 3/.test(leg("instagram", { instagram: { collaborators: ["a", "b", "c", "d"] } }, { media: ["a.png"] }) ?? "") && /takes 20/.test(leg("instagram", { instagram: { tags: Array.from({ length: 21 }, (_, i) => `u${i}`) } }, { media: ["a.png"] }) ?? ""));
check("a Story takes tags and no collaborators", /Story can't have/.test(leg("instagram", { instagram: { collaborators: ["a"] } }, { media: ["a.png"], sub: "story" }) ?? "") && leg("instagram", { instagram: { tags: ["a"] } }, { media: ["a.png"], sub: "story" }) === null);
check("people don't make a picture post a Trial reel", leg("instagram", { instagram: { tags: ["a"] } }, { media: ["a.png"] }) === null && formatLabel("instagram", null, JSON.stringify({ instagram: { tags: ["a"] } })) === null);
check("Instagram still needs its picture", /needs an image/.test(leg("instagram", ig) ?? ""));

// ── What Zernio is sent ──
const data = (provider: string, options: TargetOptions, sub: string | null = null, text = "Do you score blind?\nTell us.") => buildPlatformData({ provider, subFormat: sub, firstComment: null, options, isVideo: false, hasMedia: true, text }) ?? {};
check("LinkedIn's poll", JSON.stringify(data("linkedin", ask(["Yes", "No"], "", 14))) === JSON.stringify({ poll: { question: "Do you score blind?", options: ["Yes", "No"], duration: "FOURTEEN_DAYS" } }), data("linkedin", ask(["Yes", "No"], "", 14)));
check("X's poll, in minutes", JSON.stringify(data("twitter", ask(["Yes", "No"], "", 1))) === JSON.stringify({ poll: { options: ["Yes", "No"], duration_minutes: 1440 } }));
check("version 2 spells X's minutes its way, and only there", JSON.stringify(platformOptionsFor("twitter", data("twitter", ask(["Yes", "No"], "", 1)))) === JSON.stringify({ poll: { options: ["Yes", "No"], durationMinutes: 1440 } }) && JSON.stringify(platformOptionsFor("linkedin", data("linkedin", ask(["Yes", "No"])))) === JSON.stringify(data("linkedin", ask(["Yes", "No"]))));
check("the PDF's title", data("linkedin", { document: doc }).documentTitle === "Five ways");
const people = data("instagram", { instagram: { collaborators: ["ann"], tags: ["a", "b", "c", "d", "e"] } });
const tags = people.userTags as { username: string; x: number; y: number }[];
check("collaborators and tags, each tag inside the picture and none on another", JSON.stringify(people.collaborators) === '["ann"]' && tags.length === 5 && tags.every((t) => t.x > 0 && t.x < 1 && t.y > 0 && t.y < 1) && new Set(tags.map((t) => `${t.x},${t.y}`)).size === 5, tags);
const many = (data("instagram", { instagram: { tags: Array.from({ length: 20 }, (_, i) => `u${i}`) } }).userTags as typeof tags);
check("20 tags all fit", many.every((t) => t.y > 0 && t.y < 1) && new Set(many.map((t) => `${t.x},${t.y}`)).size === 20);
check("no collaborators with a Story", !("collaborators" in data("instagram", { instagram: { collaborators: ["ann"], tags: ["a"] } }, "story")));
check("people alone send no trial", !("trialParams" in people) && "trialParams" in data("instagram", { instagram: { trial: "MANUAL" } }));
const every: [string, TargetOptions][] = [["linkedin", ask(["Yes", "No"])], ["linkedin", { document: doc }], ["twitter", ask(["Yes", "No"])], ["instagram", { instagram: { trial: "MANUAL", collaborators: ["a"], tags: ["b"] } }]];
check("every field is on version 2's list", every.every(([p, o]) => Object.keys(platformOptionsFor(p, data(p, o))!).every((k) => V2_OPTIONS[p].includes(k))));
const body = v2PostBody({ content: "W", externalId: "p1", platforms: [{ platform: "linkedin", accountId: "a", customMedia: [{ url: "https://f/1.pdf", type: "document" }], platformSpecificData: data("linkedin", { document: doc }) }] });
check("a document in version 2's request", JSON.stringify(body).includes('"customMedia":[{"url":"https://f/1.pdf","type":"document"}]') && JSON.stringify(body).includes('"platformOptions":{"documentTitle":"Five ways"}'), body);
check("a leg's files: none with a poll, the PDF alone, else the post's", legFiles(ask(["a", "b"]), ["p"]).length === 0 && legFiles({ document: doc }, ["p"]).join() === doc.key && legFiles({}, ["p"]).join() === "p");
check("no picture is made only when nobody would see it", needsNoPicture([ask(["a", "b"]), { document: doc }]) && !needsNoPicture([ask(["a", "b"]), {}]) && !needsNoPicture([]));

// ── The PDF itself ──
const pdf = (s: string) => new TextEncoder().encode(s);
check("a PDF is read by its bytes", pdfProblem(pdf("%PDF-1.7\n…trailer << /Root 1 0 R >>")) === null && /doesn't read as a PDF/.test(pdfProblem(pdf("PK zip")) ?? ""));
check("a locked PDF is refused", /locked/.test(pdfProblem(pdf("%PDF-1.7\ntrailer << /Encrypt 9 0 R /Root 1 0 R >>")) ?? ""));

// ── What people see ──
const opts = (o: TargetOptions) => JSON.stringify(o);
check("named by what they are", formatLabel("linkedin", null, opts(ask(["a", "b"]))) === "Poll" && formatLabel("linkedin", null, opts({ document: doc })) === "PDF" && formatLabel("instagram", null, opts({ instagram: { trial: "MANUAL" } })) === "Trial reel");
check("the poll in a line", extrasLines("linkedin", ask(["Yes", "No"], "", 1), "Do you?\nMore")[0].value === "Do you? “Yes” · “No” (open 1 day)", extrasLines("linkedin", ask(["Yes", "No"], "", 1), "Do you?\nMore"));
check("the people in lines", extrasLines("instagram", ig, "").map((e) => `${e.label}: ${e.value}`).join(" | ") === "Collaborators invited: @ann | People tagged: @bob, @cy");
const seen = clientVersions({ text: "T", files: ["p.png"], extras: [] }, [{ name: "LinkedIn", text: null, files: [], bare: true, extras: [] }, { name: "Facebook", text: null, files: [], extras: [] }], () => false);
check("a client sees the poll's account with no picture, the other with it", seen.versions.length === 2 && seen.versions[0].files.length === 0 && seen.versions[1].files.length === 1, seen);
check("the brand check reads the poll and the PDF's title", partsOf({ text: "T", targets: [{ provider: "linkedin", options: opts(ask(["Guaranteed win", "No"], "Q?")) }] }).some((p) => p.text.includes("Guaranteed win")) && partsOf({ text: "T", targets: [{ provider: "linkedin", options: opts({ document: doc }) }] }).some((p) => p.text === "Five ways"));

// ── The composer's own state ──
const back = fieldsFromLegs([{ provider: "linkedin", accountRow: null, options: { document: doc } }, { provider: "twitter", accountRow: null, options: x }, { provider: "instagram", accountRow: null, options: ig }]);
check("a saved post opens as it was", back.document?.key === doc.key && back.documentTitle === "Five ways" && back.polls?.TWITTER.choices.length === 4 && back.instagramTags === "@bob, @cy" && back.instagramTrial === undefined, back);
check("the card judges what the save will", JSON.stringify(extrasFromFields(back, "TWITTER").poll) === JSON.stringify(x.poll) && extrasFromFields(back, "LINKEDIN").document?.title === "Five ways" && extrasFromFields(back, "INSTAGRAM").instagram?.collaborators?.[0] === "ann" && Object.keys(extrasFromFields(NO_FIELDS, "LINKEDIN")).length === 0);
const s = { selected: [], fields: { ...NO_FIELDS, documentPicked: { name: "a.pdf", bytes: 9 }, documentTitle: "T" }, topicId: "", campaignId: "", when: "draft", deviceFiles: 1 } as unknown as KeptState;
const fitted = fitKept(s, { accountIds: [], topicIds: [], campaignIds: [], when: { editing: false, hasAccounts: false, hasFreeSlot: false, hasOptimal: false }, startWhen: "draft" });
check("a picked PDF can't come back, its title can", fitted.fields?.documentPicked === undefined && fitted.fields?.documentTitle === "T");
check("an old post reads as before", readTargetOptions('{"instagram":{"trial":"MANUAL"}}').instagram?.trial === "MANUAL" && legFiles(readTargetOptions(null), ["p"]).join() === "p");

console.log(`post extras: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
