/** When a notice is done with: `npm run eval:notice-settle`. Pure; made-up notices. */
import { articleOf, replaced, settledBy, socialPostOf, type Facts, type Notice } from "../src/lib/notice-settle";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const day = (d: number) => new Date(Date.UTC(2026, 11, d, 12));
const A = "cart00000000000000000001", P = "cpost0000000000000000001";
let seq = 0;
const note = (o: Partial<Notice>): Notice => ({ id: `n${++seq}`, userId: "u1", kind: "approval_needed", title: "T", url: null, entityType: null, entityId: null, createdAt: day(10), ...o });
const facts = (o: Partial<Facts> = {}): Facts => ({
  now: day(20), posts: new Map(), articles: new Map(), ideas: new Map(), citations: new Map(), images: new Map(), accounts: [], lastSent: new Map(),
  wordpress: new Map(), jobs: new Map(), openTasks: new Set(), replyDrafts: new Set(), threadOwner: new Map(), setAside: new Set(), unseen: new Set(), batchWaits: new Set(), storiesWaiting: new Set(), ...o,
});
const post = (status: string, approval: string | null = null) => facts({ posts: new Map([[P, { status, approval }]]) });
const art = (o: object = {}, more: Partial<Facts> = {}) => facts({ articles: new Map([[A, { status: "draft_review", publishedAt: null, retiredAt: null, reviewerId: "u1", ...o }]]), ...more });

// ── Social posts ──
const ask = note({ entityType: "social_post", entityId: P });
check("⚠ a post still waiting stays unread", settledBy(ask, post("scheduled", "pending")) === null);
check("approved, sent back, no longer needed, deleted", [post("scheduled", "approved"), post("draft", "changes"), post("draft"), facts()].map((f) => settledBy(ask, f)).join("|") === "The post was approved.|Changes were asked for.|The post no longer needs approval.|The post was deleted.");
const fail = note({ kind: "publish_failed", entityType: "social_post", entityId: P });
check("⚠ a send that failed, went to some, or is under way stays", ["failed", "partial", "publishing"].every((s) => settledBy(fail, post(s)) === null));
check("one that went out since is done", settledBy(fail, post("posted")) === "The post has gone out." && !!settledBy(fail, post("draft")) && !!settledBy(fail, post("scheduled")));
check("⚠ news is the person's to read", ["comment", "mentioned", "approval_decided", "published"].every((kind) => settledBy(note({ kind, entityType: "social_post", entityId: P }), post("posted", "approved")) === null));
check("…unless the post is gone", !!settledBy(note({ kind: "comment", entityType: "social_post", entityId: P }), facts()));
check("an id with something added isn't looked up as a post", socialPostOf(note({ entityType: "social_post", entityId: `${P}:reconnect` })) === null && settledBy(note({ kind: "published", entityType: "social_post", entityId: `${P}:reconnect` }), facts()) === null);
const evergreen = note({ kind: "scheduled", entityType: "social_post", entityId: P });
check("a new time is news until it has passed", settledBy(evergreen, post("scheduled")) === null && !!settledBy(evergreen, post("posted")));

// ── A customer's story ──
const story = note({ kind: "assigned", entityType: "customer_story", entityId: "s1", url: "/brand/stories#s1" });
check("a customer's story waits until somebody decided on it", settledBy(story, facts({ storiesWaiting: new Set(["s1"]) })) === null && !!settledBy(story, facts()));

// ── Articles ──
const url = `/blog/${A}`;
check("the article is read from the address", articleOf({ url: `${url}?open=review`, entityType: "blog_post", entityId: "cit1" }) === A && articleOf({ url: null, entityType: "blog_post", entityId: A }) === A && articleOf({ url, entityType: "task", entityId: null }) === null);
const final = note({ title: '"Guide" is waiting for final approval', entityType: "blog_post", entityId: A, url });
const review = note({ title: '"Guide" is ready for draft review', entityType: "blog_post", entityId: A, url });
check("⚠ at the step it names, it stays", settledBy(final, art({ status: "final_approval" })) === null && settledBy(review, art()) === null);
check("moved on, or published", settledBy(final, art()) === "The article has moved on." && settledBy(review, art({ status: "published" })) === "The article was published.");
const held = note({ kind: "publish_failed", title: '"Guide" is at final approval but won\'t publish', entityType: "blog_post", entityId: A, url });
check("⚠ an article that still won't publish stays", settledBy(held, art({ status: "final_approval" })) === null && !!settledBy(held, art()));
const claim = note({ kind: "generation_failed", title: 'No source found for a claim in "Guide"', entityType: "blog_post", entityId: "cit1", url });
check("⚠ a claim without a source stays", settledBy(claim, art({}, { citations: new Map([["cit1", { verified: false }]]) })) === null);
check("sourced, or taken out", settledBy(claim, art({}, { citations: new Map([["cit1", { verified: true }]]) })) === "The claim has a source." && settledBy(claim, art()) === "The claim is no longer in the list.");
const pic = note({ kind: "generation_failed", title: 'An image for "Guide" keeps failing review', entityType: "blog_post", entityId: "img1", url });
check("a picture: pending stays, approved closes", settledBy(pic, art({}, { images: new Map([["img1", { status: "pending" }]]) })) === null && settledBy(pic, art({}, { images: new Map([["img1", { status: "approved" }]]) })) === "The article has its picture.");
const answers = note({ kind: "assigned", title: "Pat answered 3 of 4 questions", entityType: "blog_post", entityId: A, url });
check("⚠ answers for an article that was live already stay", settledBy(answers, art({ status: "published", publishedAt: day(5) })) === null && settledBy(answers, art({ status: "published", publishedAt: null })) === null);
check("…and close once it is published after them", settledBy(answers, art({ status: "published", publishedAt: day(12) })) === "The article was published.");
const found = note({ kind: "published", title: "“Guide” is on your website", entityType: "blog_post", entityId: A, url: `/inbox?at=article:${A}` });
check("found on the website: stays until it is marked or taken back, and other news about it isn't touched", settledBy(found, art({ status: "final_approval" })) === null && settledBy(found, art({ status: "published" })) === "The article is marked as published." && !!settledBy(found, art()) && settledBy(note({ kind: "published", title: "“Guide” was published", entityType: "blog_post", entityId: A, url }), art({ status: "published", publishedAt: day(12) })) === null);
const due = note({ kind: "scheduled", title: "“Guide” is due on your website", entityType: "blog_post", entityId: A, url: `/inbox?at=article:${A}` });
check("⚠ its day came: stays until somebody put it there", settledBy(due, art({ status: "final_approval", scheduledAt: day(19) })) === null);
check("…and closes when it is marked, sent back, given a new day or none", [art({ status: "published" }), art(), art({ status: "final_approval", scheduledAt: day(25) }), art({ status: "final_approval", scheduledAt: null })].map((f) => settledBy(due, f)).join("|") === "The article is marked as published.|The article went back to review.|It has a new day.|Its day was taken off.");
const yours = note({ kind: "assigned", title: 'You\'re the reviewer for "Guide"', entityType: "blog_post", entityId: A, url });
check("the reviewer: yours stays, given on closes", settledBy(yours, art()) === null && settledBy(yours, art({ reviewerId: "u2" })) === "Somebody else reviews it now.");
check("deleted, and retired", settledBy(note({ kind: "comment", entityType: "blog_post", entityId: A, url }), facts()) === "The article was deleted." && settledBy(claim, art({ retiredAt: day(12) })) === "The article was retired." && settledBy(note({ kind: "comment", entityType: "blog_post", entityId: A, url }), art({ retiredAt: day(12) })) === null);

// ── Everything else ──
const wrote = note({ kind: "message", entityType: "inbox_message", entityId: "t_1" });
check("⚠ a message nobody has answered stays", settledBy(wrote, facts({ unseen: new Set(["message:t_1"]) })) === null);
check("answered or marked read, and set aside", settledBy(wrote, facts({ unseen: new Set(["message:t_2", "comment:t_1"]) })) === "Somebody answered it or marked it as read." && settledBy(wrote, facts({ setAside: new Set(["conversation:t_1"]) })) === "It was set aside.");
const under = note({ kind: "post_comment", entityType: "inbox_comment", entityId: "p_1" }), rated = note({ kind: "customer_review", entityType: "inbox_review", entityId: "r_1" });
check("⚠ a comment and a review nobody has looked at stay", settledBy(under, facts({ unseen: new Set(["comment:p_1"]) })) === null && settledBy(rated, facts({ unseen: new Set(["review:r_1"]) })) === null);
check("…and close like a message", settledBy(under, facts({ setAside: new Set(["comment:p_1"]) })) === "It was set aside." && settledBy(rated, facts({ unseen: new Set(["message:r_1"]) })) === "Somebody answered it or marked it as read.");
const idea = note({ kind: "generation_failed", entityType: "blog_idea", entityId: "i1" });
check("an idea still to be drafted stays", settledBy(idea, facts({ ideas: new Map([["i1", { status: "approved" }]]) })) === null && settledBy(idea, facts({ ideas: new Map([["i1", { status: "drafted" }]]) })) === "The article was written.");
const roll = (d: number) => note({ kind: "generation_failed", entityType: "blog_idea", entityId: "rollup:2026-12-10", createdAt: day(d) });
check("a day of failures closes after a week", settledBy(roll(18), facts()) === null && !!settledBy(roll(10), facts()));
const lost = note({ kind: "account_broken", title: "Instagram can't publish", entityType: "zernioAccount" });
const acc = (broken: boolean, at: number | null) => facts({ accounts: [{ network: "instagram", label: "Instagram", broken, checkedAt: at ? day(at) : null }] });
check("⚠ an account counts as back only when it was read since", settledBy(lost, acc(true, 15)) === null && settledBy(lost, acc(false, 9)) === null && settledBy(lost, acc(false, null)) === null && settledBy(lost, acc(false, 15)) === "The account works again.");
const sendLost = note({ kind: "account_broken", title: "facebook, linkedin needs reconnecting", entityType: "social_account", entityId: "w:1:facebook,linkedin".replace("w:1", "w1") });
check("⚠ a send proved it lost: every network must have sent since", settledBy(sendLost, facts({ lastSent: new Map([["facebook", day(12)]]) })) === null && settledBy(sendLost, facts({ lastSent: new Map([["facebook", day(12)], ["linkedin", day(8)]]) })) === null && !!settledBy(sendLost, facts({ lastSent: new Map([["facebook", day(12)], ["linkedin", day(13)]]) })));
check("⚠ …and another account on the network having sent proves nothing while one reads as broken", settledBy(sendLost, facts({ lastSent: new Map([["facebook", day(12)], ["linkedin", day(13)]]), accounts: [{ network: "facebook", label: "Facebook", broken: true, checkedAt: day(13) }] })) === null);
const wp = note({ kind: "account_broken", entityType: "wordpress", entityId: "w1" });
check("the website", settledBy(wp, facts({ wordpress: new Map([["w1", { status: "error" }]]) })) === null && settledBy(wp, facts({ wordpress: new Map([["w1", { status: "connected" }]]) })) === "The connection works again.");
const job = note({ kind: "job_failed", entityType: "job_name", entityId: "blog.x" });
const jobs = (failed: number, d: number | null) => facts({ jobs: new Map([["blog.x", { failed, lastDone: d ? day(d) : null }]]) });
check("a job: failed and nothing since stays; none failed, or worked since, closes", settledBy(job, jobs(1, null)) === null && settledBy(job, jobs(1, 9)) === null && !!settledBy(job, jobs(0, null)) && !!settledBy(job, jobs(1, 15)));
check("⚠ a job that gave up yesterday is still said", settledBy(note({ ...job, createdAt: day(19) }), { ...jobs(1, 20), now: day(20) }) === null);
const task = note({ kind: "assigned", title: "Review: Guide", entityType: "task", url: "/production/tasks" });
check("a task: open stays, done closes, and only your own counts", settledBy(task, facts({ openTasks: new Set(["u1|Review: Guide"]) })) === null && !!settledBy(task, facts({ openTasks: new Set(["u2|Review: Guide"]) })));
check("⚠ a task that was renamed is still open", settledBy({ ...task, entityId: "t9" }, facts({ openTasks: new Set(["u1|t9", "u1|Another name"]) })) === null && !!settledBy({ ...task, entityId: "t9" }, facts({ openTasks: new Set(["u1|Review: Guide"]) })));
const thread = note({ kind: "assigned", entityType: "inbox_conversation", entityId: "t1" });
check("a thread: yours stays; given on or set aside closes", settledBy(thread, facts({ threadOwner: new Map([["conversation:t1", "u1"]]) })) === null && settledBy(thread, facts({ threadOwner: new Map([["conversation:t1", "u2"]]) })) === "Somebody else has it now." && settledBy(thread, facts({ threadOwner: new Map([["conversation:t1", "u1"]]), setAside: new Set(["conversation:t1"]) })) === "It was set aside.");
const reply = note({ entityType: "zernio_post", entityId: "z1", url: "/social/engage?post=z1" });
check("a comment reply", settledBy(reply, facts({ replyDrafts: new Set(["z1"]) })) === null && !!settledBy(reply, facts()));
const batch = note({ entityType: "caption_batch", entityId: "b1", url: "/social/approvals" });
check("⚠ a batch stays while one of its own posts waits, whatever else does", settledBy(batch, facts({ batchWaits: new Set([batch.id]) })) === null && !!settledBy(batch, facts({ batchWaits: new Set(["another"]) })) && !!settledBy(batch, facts()));
const sheet = note({ url: "/social" });
check("an imported spreadsheet's notice is a batch, also where it pointed at /social", settledBy(sheet, facts({ batchWaits: new Set([sheet.id]) })) === null && !!settledBy(sheet, facts()) && settledBy(note({ url: "/elsewhere" }), facts()) === null);
check("a month's budget closes with the month", settledBy(note({ kind: "ai_budget" }), facts()) === null && settledBy(note({ kind: "ai_budget", createdAt: new Date("2026-11-28T00:00:00Z") }), facts()) === "That month is over.");
check("⚠ what nobody can tell stays", ["security", "submission", "comment", "job_failed", "account_broken", "assigned", "generation_failed", "something_new"].every((kind) => settledBy(note({ kind, entityType: "client", entityId: "c1" }), facts()) === null));

// ── Said again ──
const old = note({ kind: "publish_failed", entityId: A, title: "Held", createdAt: day(1) }), newer = note({ kind: "publish_failed", entityId: A, title: "Held", createdAt: day(9) });
check("the newest of the same notice stays", [...replaced([old, newer])].join() === old.id);
check("⚠ never another person's, another matter's, or a second comment", replaced([old, note({ ...newer, id: "x", userId: "u2" }), note({ ...newer, id: "y", entityId: "other" }), note({ ...newer, id: "z", title: "Other" })]).size === 0 && replaced([note({ kind: "comment", entityId: A }), note({ kind: "comment", entityId: A })]).size === 0);
check("two batches without a matter are two; an account's state is one", replaced([note({}), note({})]).size === 0 && replaced([note({ ...lost, id: "a1" }), note({ ...lost, id: "a2", createdAt: day(11) })]).size === 1);
console.log(bad ? `${bad} of ${n} failed` : `notice-settle: all ${n} passed`);
process.exit(bad ? 1 : 0);
