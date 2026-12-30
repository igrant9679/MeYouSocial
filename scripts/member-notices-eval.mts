// Telling a signed-up workspace before it stops (2026-12-30): when an email is due and what it says. src/lib/member-notices.ts.
//
//   npx tsx scripts/member-notices-eval.mts        (npm run eval:member-notices)
//
// No database, no mail. Exit 1 on any failure. Made-up data only.

process.env.DATABASE_URL ??= "postgres://nobody@localhost:1/none";
const N = await import("../src/lib/member-notices");
type State = import("../src/lib/member-notices").NoticeState;
let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`); }
};

const now = new Date("2027-01-10T15:00:00Z");
const DAY = 86_400_000;
const at = (days: number) => new Date(now.getTime() + days * DAY);
const since = at(-20);
const s = (o: Partial<State> = {}): State => ({ createdAt: at(-10), fromWebsite: false, trialEndsAt: at(10), usedPct: 0, capsKey: "1000000/30", hold: null, joined: true, invitation: null, told: [], ...o });
const due = (o: Partial<State>, from: Date | null = since) => N.dueMemberNotices(s(o), from, now).map((d) => d.kind).join();
const told = (kind: string, key: string, days: number) => ({ kind, key, createdAt: at(days) });

// ── The end ──
check("ten days left: nothing", due({}) === "");
check("Publisher's own trial: three days before", due({ trialEndsAt: at(3) }) === "ending" && due({ trialEndsAt: at(3.1) }) === "");
check("a membership: five days before, since two of them are grace", due({ fromWebsite: true, trialEndsAt: at(5) }) === "ending" && due({ fromWebsite: true, trialEndsAt: at(5.1) }) === "");
check("told once about one end", due({ trialEndsAt: at(1), told: [told("ending", at(1).toISOString().slice(0, 10), -2)] }) === "");
check("an end that moves a little is not told again", due({ trialEndsAt: at(2), told: [told("ending", "2027-01-11", -2)] }) === "");
check("a trial given more days is warned of its new end", due({ trialEndsAt: at(2), told: [told("ending", "2027-01-05", -8)] }) === "ending");
check("not on a trial's first day", due({ createdAt: at(-0.5), trialEndsAt: at(2) }) === "");
check("no trial, no warning", due({ trialEndsAt: null, usedPct: 100 }) === "");

// ── The allowance ──
check("80% and no less", due({ usedPct: 80 }) === "allowance" && due({ usedPct: 79 }) === "");
check("once for one allowance, again when the operator changes it", due({ usedPct: 90, told: [told("allowance", "1000000/30", -1)] }) === "" && due({ usedPct: 90, told: [told("allowance", "500000/30", -1)] }) === "allowance");
check("both at once are one round", due({ usedPct: 85, trialEndsAt: at(2) }) === "ending,allowance");

// ── The pause ──
const ended = (days: number) => ({ hold: { reason: "trial_ended" as const, since: at(days) } });
const usedUp = { hold: { reason: "trial_used_up" as const, since: null } };
check("paused: that and nothing else", due({ ...ended(-0.01), trialEndsAt: at(-0.01), usedPct: 100 }) === "paused" && due({ ...usedUp, usedPct: 100, trialEndsAt: at(2) }) === "paused");
check("paused before they were turned on: nothing", due(ended(-1), at(-0.5)) === "");
check("a pause a week old is not news", due(ended(-8)) === "");
check("told once", due({ ...ended(-1), told: [told("paused", N.pausedKey(ended(-1).hold, ""), -1)] }) === "");
check("the same pause with another reason: no second email", due({ ...ended(-0.1), told: [told("paused", "trial_used_up:1000000/30", -3)] }) === "");
check("paused again after it was going: told", due({ ...ended(-0.1), told: [told("paused", "trial_used_up:1000000/30", -9), told("ending", "x", -3)] }) === "paused");

// ── The invitation ──
const inv = (days: number, o: object = {}) => ({ joined: false, invitation: { id: "i1", createdAt: at(days), expiresAt: at(days + 30), ...o } });
check("unopened for three days: one reminder", due(inv(-3)) === "invite" && due(inv(-2.9)) === "" && due({ ...inv(-9), told: [told("invite", "i1", -6)] }) === "");
check("not once they are in, nor when it ran out", due({ ...inv(-4), joined: true }) === "" && due(inv(-31)) === "");
check("the end carries the link itself: no second email", due({ ...inv(-9), trialEndsAt: at(2) }) === "ending");

// ── What the operator is shown ──
const next = (o: Partial<State>) => { const n = N.nextNotice(s(o), now); return n && `${n.kind} ${n.at.toISOString().slice(0, 10)}`; };
check("the next one in sight, the sooner first", next({}) === "ending 2027-01-17" && next({ ...inv(-1) }) === "invite 2027-01-12", next({ ...inv(-1) }));
check("none while paused, or with nothing to come", next(usedUp) === null && next({ trialEndsAt: null }) === null);

// ── What it says ──
type Mail = Parameters<typeof N.renderMemberNotice>[0];
const mail = (o: Partial<Mail>) => N.renderMemberNotice({ workspaceName: "Acme <b>&\nSons", kinds: ["ending"], fromWebsite: false, hold: null, usedPct: 40, endsAt: at(3), invitation: null, origin: "https://p.example", membershipUrl: "https://m.example/join/", ownKey: false, fmt: (d) => d.toISOString().slice(0, 10), ...o });
const end = mail({});
check("the subject is one line and names the workspace", end.subject === "Acme <b>& Sons's free trial ends soon", end.subject);
check("the day, what happens, what stays", end.text.includes("ends on 2027-01-13") && end.text.includes("paused then unless you become a member") && end.text.includes("Nothing is deleted"));
check("a name is text, never markup", end.html.includes("Acme &lt;b&gt;&amp; Sons") && !end.html.includes("<b>&"));
check("the button goes to the membership page", end.html.includes('href="https://m.example/join/"') && end.text.includes("Become a member: https://m.example/join/"));
const web = mail({ fromWebsite: true });
check("a membership's end is about its first payment, never a promise it will be taken", web.text.includes("first payment hasn't arrived by 2027-01-13") && !/become a member/i.test(web.text) && !/automatic/i.test(web.text));
check("their own key: said until they have one", end.text.includes("Settings → Keys") && !mail({ ownKey: true }).text.includes("Settings → Keys"));
const both = mail({ kinds: ["ending", "allowance"], usedPct: 85 });
check("both in one email", both.text.includes("ends on 2027-01-13") && both.text.includes("used 85%"));
const use = mail({ kinds: ["allowance"], usedPct: 82 });
check("the allowance says how much and what 100% does", use.subject.endsWith("has used 82% of its free trial's AI") && use.text.includes("At 100% the workspace is paused until you become a member"));
const p = mail({ kinds: ["paused"], hold: "trial_ended" });
check("paused: why, what it means, how it opens again", p.subject.endsWith("is paused") && p.text.includes("free trial has ended") && p.text.includes("nothing is published") && p.text.includes("opens again as it was once you become a member"));
const l = mail({ kinds: ["paused"], hold: "membership_lapsed", fromWebsite: true });
check("a lapsed membership is renewed", l.text.includes("Renew the membership: https://m.example/join/") && l.text.includes("membership is renewed"));
const pi = mail({ kinds: ["paused"], hold: "trial_ended", fromWebsite: true, invitation: { url: "https://p.example/invitations/tok", expiresAt: at(20) } });
check("paused, and never joined: the button is the membership, not a link that opens nothing", !pi.html.includes("/invitations/tok") && !pi.text.includes("invitation works") && pi.html.includes("https://m.example/join/"), pi.text);
const i = mail({ kinds: ["invite"], fromWebsite: true, endsAt: null, invitation: { url: "https://p.example/invitations/tok", expiresAt: at(20) } });
check("the reminder: their own link, until when", i.subject.startsWith("Reminder:") && i.text.includes("Open your workspace: https://p.example/invitations/tok") && i.text.includes("works until 2027-01-30"));
check("someone who hasn't joined gets their link with a warning too", mail({ invitation: { url: "https://p.example/invitations/tok", expiresAt: at(20) } }).html.includes('href="https://p.example/invitations/tok"'));
check("every kind has words for the operator", N.NOTICE_KINDS.every((k) => N.KIND_WORDS[k]));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
