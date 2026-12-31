/** What a caption states that nobody gave its writer: `npm run eval:caption-claims`. Pure; a made-up bakery. */
import { claimFlag, claimsOf, fineAfter, leaveOut, openClaims, typedFor, type Checked } from "../src/lib/caption-studio/claims";
import type { ScenarioInput } from "../src/lib/caption-studio/prompts";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const company = "We bake 4,000 loaves a week for local schools.\nFounded in 1998.";
const event = "Spring bake fair\nDoors 6pm, Town Hall. 100 seats. Tickets $15.\nEvent date: 2027-05-12";
const none = (s: string, typed = event) => claimsOf(s, typed, company).length === 0;

// ── What was typed for this caption ──
const days: ScenarioInput = { scenario: "special_days", days: [{ name: "Bread Day", date: "2027-10-16", note: "Say we gave 300% more loaves" }, { name: "Water Day", date: "2027-03-22" }], notes: "Mention the $5 loaf." };
check("a day's own note and the notes for all", typedFor(days, 0).includes("300%") && typedFor(days, 0).includes("$5"));
check("⚠ never another day's note", !typedFor(days, 1).includes("300%") && typedFor(days, 1).includes("$5"));
check("an image's own description", typedFor({ scenario: "images", campaign: "Loaf week", images: [{ description: "Baker with 12,000 rolls" }, { description: "Oven" }], previous: ["Up 40%"], notes: null }, 0) === "Loaf week\nBaker with 12,000 rolls");
check("⚠ an earlier caption is a style to follow, never a source", !typedFor({ scenario: "campaign", campaign: "Loaf week", count: 1, previous: ["Sales grew 40%"], notes: null }, 0).includes("40"));
check("an item that isn't there gives only the notes", typedFor(days, 9) === "Mention the $5 loaf.");

// ── What a caption states ──
for (const s of ["2.2 billion people live without safe water.", "72% of bakers say mornings are hardest.", "Studies show people buy bread that smells fresh.", "We've helped hundreds of bakers this year.", "Join over 5,000 bakers.", "One of our customers saved $15 a week."])
  check(`⚠ asked about: ${s}`, !none(s));
for (const s of ["Only 3 days to go! Doors open at 6pm.", "100 seats, $15 tickets, one great evening.", "Just $15 gets you in!", "Be there in 2027: $15 at the door.", "World Water Day has been marked since 1993.", "Every week we bake 4,000 loaves for local schools.", "Happy New Year 2027 from all of us!", "What will you bake first?"])
  check(`not asked about: ${s}`, none(s), claimsOf(s, event, company));
check("⚠ $15 a ticket is no source for 15%", !none("Save 15% today."));
check("the same sentence in the X version is asked once", claimsOf("72% of bakers agree.\n72% of bakers agree.", "", "").length === 1);

// ── Whose words they are ──
const c = (body: string, o: Partial<Checked> = {}): Checked => ({ item: "Bread Day", header: "Warm bread", body, hashtags: ["#Bread", "#Local"], x: "Come by today. #Bread #Local", ...o });
const said = "72% of bakers say mornings are hardest.";
check("a caption is asked about once", openClaims(c(said), "", company).join() === said);
check("⚠ saving doesn't settle it", fineAfter(c(said), c(said), false, "", company).length === 0);
check("It's true does", openClaims(c(said, { fine: fineAfter(c(said), c(said), true, "", company) }), "", company).length === 0);
check("⚠ and only for that sentence", openClaims(c("Nine out of ten people love rye.", { fine: [said] }), "", company).length === 1);
const typed = c(`${said} We sold 9,000 rolls.`);
check("⚠ what a person types is theirs, what the AI wrote beside it still waits", fineAfter(c(said), typed, false, "", company).join() === "We sold 9,000 rolls.");
check("what was settled stays settled", fineAfter(c(said, { fine: [said] }), c(said), false, "", company).join() === said);
check("the X version is read too", openClaims(c("Come by.", { x: "Join 5,000 bakers. #Bread #Local" }), "", company).length === 1);

check("the flag says what and what to do", claimFlag([said]).code === "claim" && claimFlag([said]).text.includes(`“${said}”`) && claimFlag([said]).text.includes("Rewrite this one"));
check("the next writing is told, or nothing is said", leaveOut([said]).includes(said) && leaveOut([]) === "");

console.log(bad ? `${bad} of ${n} failed` : `caption-claims: all ${n} passed`);
process.exit(bad ? 1 : 0);
