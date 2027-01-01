// What waits on one person in every workspace: the Inbox's "All workspaces" tab.
//
//   npx tsx scripts/inbox-everywhere-eval.mts        (npm run eval:inbox-everywhere)
//
// The order, the sentences and the numbers (src/lib/inbox-everywhere.ts), and by reading the sources: the same doors as
// a workspace's own pages, the Inbox's own number, and a switch that checks the membership. Exit 1 on any failure.
import { readFileSync } from "node:fs";

const { arrange, behindRows, everywhereLine, waited, SHUT_SAYS, SPACE_ROWS } = await import("../src/lib/inbox-everywhere");
const { inboxHref, inboxReturn } = await import("../src/lib/inbox-queue");
type Space = import("../src/lib/inbox-everywhere").Space;

let failed = 0, passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}

const DAY = 86_400_000, now = Date.UTC(2026, 11, 31, 12);
const items = (...ages: number[]) => ages.map((d, i) => ({ key: `post:item${i}xx`, since: now - d * DAY, lane: "you" })) as unknown as Space["items"];
const space = (name: string, list: Space["items"], over: Partial<Space> = {}): Space => ({ id: name.toLowerCase(), name, items: list, waiting: list.length, shut: null, ...over });

const e = arrange([space("Calm", []), space("New", items(1)), space("Old", items(9, 2)), space("Held", [], { shut: "held" })]);
check("the one that waited longest is at the top", e.busy.map((s) => s.name).join() === "Old,New", e.busy);
check("one with nothing waiting is named apart", e.quiet.map((s) => s.name).join() === "Calm");
check("one that can't be shown is never among those with nothing waiting", e.shut.map((s) => s.name).join() === "Held" && !e.quiet.some((s) => s.shut));
check("the total adds up what the Inboxes say", e.total === 3);
check("…and a shut one adds nothing", arrange([space("X", items(1), { shut: "unread" })]).total === 0);
check("something counted that no list holds still shows its workspace", arrange([space("Far", [], { waiting: 4 })]).busy.length === 1);

check("the sentence counts things and workspaces", everywhereLine(arrange([space("A", items(1)), space("B", items(2))])) === "2 things need you in 2 of your workspaces.");
check("one thing in one workspace names it", everywhereLine(arrange([space("A", items(1)), space("B", [])])) === "1 thing needs you in A.");
check("nothing anywhere says so", everywhereLine(arrange([space("A", []), space("B", [])])) === "Nothing needs you in any of your workspaces.");
const partly = everywhereLine(arrange([space("A", []), space("B", [], { shut: "unread" })]));
check("nothing in the ones that could be read never claims all of them", !/any of your workspaces/.test(partly) && /couldn't be included/.test(partly), partly);

check("five rows, then how many more", SPACE_ROWS === 5 && behindRows(space("A", items(1, 2, 3, 4, 5, 6, 7))) === 2);
check("…including what the Inbox's own lists left out", behindRows(space("A", items(1, 2, 3, 4, 5, 6, 7), { waiting: 12 })) === 7 && behindRows(space("A", items(1), { waiting: 4 })) === 3);
check("no more, no line", behindRows(space("A", items(1, 2))) === 0);
const at = (kind: "post" | "article" | "website", ms: number) => waited({ kind, since: now - ms }, now);
check("how long it waited", at("post", 3_600_000) === "since today" && at("post", DAY) === "1 day" && at("post", 12.5 * DAY) === "12 days" && at("post", -DAY) === "since today");
check("an article's date is its last change, and is called that", at("website", 3_600_000) === "changed today" && at("article", DAY) === "changed 1 day ago" && at("website", 116 * DAY) === "changed 116 days ago");
check("each reason for a shut one reads after its name", Object.values(SHUT_SAYS).every((s) => /^[a-z]/.test(s) && s.endsWith(".")));
check("the tab has an address, and an action may come back to it", inboxHref({ view: "all" }) === "/inbox?view=all" && inboxReturn("/inbox?view=all") === "/inbox?view=all");

const src = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const data = src("src/lib/inbox-everywhere-data.ts"), doors = src("src/lib/workspace-doors.ts"), menu = src("src/lib/workspace-badges.ts"), acl = src("src/lib/acl.ts");
check("a workspace on hold is closed here as its own pages are", /workspaceHold\(/.test(doors) && /isPlatformOperator\(user\.email\)/.test(doors) && /workspaceHold\(target\.workspaceId\)/.test(acl));
check("…and so is one that asks two-factor of an admin without it", doors.includes('"security:require_2fa_admins"') && acl.includes('"security:require_2fa_admins"'));
check("both doors stand before anything is read", data.includes("shutDoor(user, m)") && data.indexOf("shutDoor(user, m)") < data.indexOf("getInboxLists(m."));
check("the menu's number stands behind the same doors", /shutDoor\(user, m\)\.then\(\(shut\) => \(shut \? 0 : getInboxLists\(/.test(menu));
check("only active memberships are read", /memberships\.filter\(\(m\) => m\.status === "active"\)/.test(data));
check("the number is the Inbox's own", /waitingOnYou\(/.test(data) && !/stripCounts/.test(data));
check("a reading that fails is said, never shown as empty", /return shut\("unread"\)/.test(data));
const act = src("src/app/actions/workspace-switch.ts").split("export async function openInboxInWorkspaceAction")[1]?.split("\n}\n")[0] ?? "";
check("opening one checks the membership before it switches", act.indexOf('status === "active"') > 0 && act.indexOf('status === "active"') < act.indexOf("setActive(") && /isInboxKey\(at\)/.test(act));
check("the red number beside the workspace's name opens it", /href="\/inbox\?view=all"[^>]*data-elsewhere/.test(src("src/components/WorkspaceSwitcher.tsx")));

check("the workspace's name at the top follows a switch made from the page", /<select\s+key=\{activeId\}/.test(src("src/components/WorkspaceSwitcher.tsx")));
check("no row's form stands in a paragraph", !/<p\b(?:(?!<\/p>)[\s\S])*<Open\b/.test(src("src/components/InboxEverywhere.tsx")));

console.log(failed ? `\n${failed} failed, ${passed} passed` : `inbox everywhere: ${passed} checks passed`);
process.exit(failed ? 1 : 0);
