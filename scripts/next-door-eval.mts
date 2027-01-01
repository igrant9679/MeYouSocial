/** Two workspaces on one shared account keep an hour apart: `npm run eval:next-door`. Pure; made-up posts. */
import { clearSlot, closeLine, closeTo, nearFor, type NextDoor } from "../src/lib/social/next-door";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const at = (day: number, h: number, m = 0) => new Date(Date.UTC(2027, 0, day, h, m));
const post = (id: string, when: Date, accountIds = ["li"]): NextDoor => ({ id, at: when.toISOString(), accountIds, where: "LinkedIn (Example)", providers: ["LINKEDIN"], who: "Example Products", text: null });

// ── Too close ──
const nine = post("a", at(4, 9));
check("59 minutes either way is close, an hour isn't", !!closeTo(at(4, 9, 59), ["li"], [nine]) && !!closeTo(at(4, 8, 1), ["li"], [nine]) && !closeTo(at(4, 10), ["li"], [nine]) && !closeTo(at(4, 8), ["li"], [nine]));
check("⚠ only on an account both use", closeTo(at(4, 9), ["fb"], [nine]) === null && closeTo(at(4, 9), [], [nine]) === null);
check("the nearest one is named", closeTo(at(4, 9, 20), ["li"], [nine, post("b", at(4, 9, 30))])?.id === "b");
check("a time that can't be read is never close", closeTo(new Date("x"), ["li"], [nine]) === null);
check("the sentence", closeLine(at(4, 9), nine).endsWith("at the same time as this one.") && closeLine(at(4, 8, 59), nine).endsWith("1 minute after this one.") && closeLine(at(4, 9, 15), nine) === "Example Products has a post to LinkedIn (Example) 15 minutes before this one.");

// ── The slot a queued post takes ──
type S = { at: Date; category: string | null };
const slot = (d: Date, category: string | null = null): S => ({ at: d, category });
const pick = (want: string | null) => (free: S[]) => free.find((s) => s.category === want) ?? free.find((s) => s.category === null) ?? null;
const day = [slot(at(4, 9)), slot(at(4, 12)), slot(at(5, 9))];
const near = nearFor([nine], ["li", "x"]);
check("the next clear slot is taken instead", clearSlot(day, pick(null), near)?.at.getTime() === at(4, 12).getTime());
check("⚠ nothing changes for a post that doesn't go there", nearFor([nine], ["x"]) === undefined && clearSlot(day, pick(null), nearFor([nine], ["x"])) === day[0] && clearSlot(day, pick(null)) === day[0]);
check("a clear first slot stays", clearSlot(day, pick(null), nearFor([post("z", at(5, 9))], ["li"])) === day[0]);
const daily = Array.from({ length: 20 }, (_, i) => slot(at(4 + i, 9)));
const sameTime = nearFor(daily.map((s, i) => post(String(i), s.at)), ["li"]);
check("⚠ every slot close: it goes out all the same, in the first", clearSlot(daily, pick(null), sameTime) === daily[0]);
const late = nearFor(daily.slice(0, 7).map((s, i) => post(String(i), s.at)), ["li"]), later = nearFor(daily.slice(0, 8).map((s, i) => post(String(i), s.at)), ["li"]);
check("⚠ a clear one a week later is taken, later than that isn't", clearSlot(daily, pick(null), late) === daily[7] && clearSlot(daily, pick(null), later) === daily[0]);
const lanes = [slot(at(4, 9), "Tips"), slot(at(4, 12)), slot(at(6, 9), "Tips")];
check("⚠ it stays in its own lane", clearSlot(lanes, pick("Tips"), near) === lanes[2] && clearSlot(lanes.slice(0, 2), pick("Tips"), near) === lanes[0]);
check("no slot, no slot", clearSlot([], pick(null), near) === null);

console.log(bad ? `next-door: ${bad} of ${n} failed` : `next-door: all ${n} passed`);
process.exit(bad ? 1 : 0);
