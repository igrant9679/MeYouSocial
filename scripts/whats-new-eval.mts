// What's new: what the Inbox lists, and which page wears a mark (2026-12-31).
//   npm run eval:whats-new
import { CARD_MAX, seenKey, sinceLastLook, WHATS_NEW, whatsNewFor, whatsNewKey } from "../src/lib/whats-new";
import { leadsAway, newsByPage, newsHere, pagesOf } from "../src/lib/whats-new-pages";
import { STAGES, STAGE_HREFS, currentTab } from "../src/lib/stages";

let bad = 0, n = 0;
const check = (name: string, ok: boolean, got?: unknown) => { n++; if (!ok) { bad++; console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`); } };

const newest = WHATS_NEW[0];
const now = new Date(`${newest.date}T12:00:00Z`);
const mine = (dismissed: string[] = [], o: object = {}) => whatsNewFor({ now, joinedAt: new Date("2026-01-01"), admin: true, canOpen: () => true, dismissed: new Set(dismissed), ...o });
const all = mine();
check("ids are used once", new Set(WHATS_NEW.map((e) => e.id)).size === WHATS_NEW.length);
check("newest first", WHATS_NEW.every((e, i) => !i || WHATS_NEW[i - 1].date >= e.date), WHATS_NEW.filter((e, i) => i && WHATS_NEW[i - 1].date < e.date).map((e) => e.id));

const looked = [seenKey(newest.id), ...all.slice(0, CARD_MAX).map((e) => whatsNewKey(e.id))];
check("nothing looked at yet: the Inbox has them all", sinceLastLook(all, new Set()).length === all.length);
check("⚠ one Got it empties the Inbox line, however many there were", all.length > CARD_MAX && sinceLastLook(mine(looked), new Set(looked)).length === 0);
check("…and the ones it didn't list are still marked", mine(looked).length === all.length - CARD_MAX);
const earlier = [seenKey(WHATS_NEW[2].id)];
check("a newer change brings the line back, with only the newer ones", sinceLastLook(all, new Set(earlier)).map((e) => e.id).join() === WHATS_NEW.slice(0, 2).map((e) => e.id).join());
check("the latest look counts when there were several", sinceLastLook(all, new Set([...earlier, seenKey(WHATS_NEW[1].id)])).length === 1);

const e = (id: string, o: object = {}) => ({ id, date: "2026-12-31", title: id, body: "", ...o });
const by = newsByPage([e("a", { href: "/blog?x=1#y" }), e("b", { href: "/notifications", on: ["/social/engage", "/blog"] }), e("c"), e("d", { href: "/blog", on: ["/blog"] })]);
check("a page is the link's address without its query, plus the pages named", JSON.stringify(by) === JSON.stringify({ "/blog": ["a", "b", "d"], "/notifications": ["b"], "/social/engage": ["b"] }), by);
check("a page inside a tab wears the tab's marks", newsHere(by, "/blog/abc", "/blog").join() === "a,b,d");
check("its own and its tab's count once", newsHere(by, "/blog", "/blog?view=list").join() === "a,b,d");
check("no change, no mark", newsHere(by, "/ideas", null).length === 0 && newsHere(by, "/ideas", "/ideas").length === 0);
check("a link to the page you are on isn't offered; one to a part of it is", !leadsAway("/blog", "/blog") && leadsAway("/blog#x", "/blog") && !leadsAway(undefined, "/blog"));

const tabs = STAGE_HREFS.flatMap((s) => [s as string, ...STAGES[s].tabs({ channelId: "c1", studio: true, admin: true, operator: true }).map((t) => t.href.split("?")[0])]);
const strays = WHATS_NEW.flatMap((x) => (x.on ?? []).filter((p) => !tabs.includes(p)).map((p) => `${x.id} ${p}`));
check("⚠ every page named in `on` is a tab, or its mark shows nowhere", strays.length === 0, strays);
const articles = STAGES["/publish"].tabs({ channelId: "c1", studio: true, admin: true, operator: true });
check("an article's page is under the tab its changes name", currentTab("/blog/abc", articles)?.href.split("?")[0] === "/blog");
const placed = all.filter((x) => pagesOf(x).some((p) => tabs.includes(p))).length;
check("most changes are marked on a page", placed / all.length > 0.8, `${placed} of ${all.length}`);

console.log(bad ? `whats-new: ${n - bad} passed, ${bad} FAILED` : `whats-new: all ${n} passed (${placed} of ${all.length} changes have a page)`);
process.exit(bad ? 1 : 0);
