/** "Write a reply" in Engage, the pure half: `npm run eval:reply-draft`. Made-up people and companies. */
import { askedNow, nothingToAnswer, replyFrom, replySystem, toCheck, type Turn } from "../src/lib/social/reply-draft";
import { PURPOSE_TIER } from "../src/lib/llm/tiers";
import { FOR_READERS } from "../src/lib/writing-language";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const them = (text: string): Turn => ({ us: false, who: "Jo", text }), us = (text: string): Turn => ({ us: true, who: null, text });
const ask = (thread: Turn[], o: object = {}) => nothingToAnswer({ kind: "dm", thread, typed: "", guidance: "", ...o });

check("what they wrote since our last answer", askedNow([them("Hi"), us("Hello!"), them("Are you open?"), them("On Friday?")]) === "Are you open?\nOn Friday?");
check("their question can be answered", ask([them("Are you open?")]) === null);
check("the last message is ours: said, unless there is something to tell them", /is yours/.test(ask([them("Hi"), us("Hello!")]) ?? "") && ask([them("Hi"), us("Hello!")], { guidance: "Say we are closed" }) === null);
check("only a picture came: said", /no words/.test(ask([them("")]) ?? ""));
check("a review with stars and no words can be answered, one with neither can't", ask([them("")], { kind: "review", rating: 2 }) === null && ask([them("")], { kind: "review", rating: null }) !== null);
check("words already typed are enough", ask([], { typed: "we open at 9" }) === null);

const ok = replyFrom('Sure!\n{"reply":"Thanks, Jo.\\nWe will find out.","missing":["Do you ship  abroad?", 3, ""]}');
check("the reply and what is missing", ok?.text === "Thanks, Jo.\nWe will find out." && ok.missing.join("|") === "Do you ship abroad?", ok);
check("⚠ anything but the protocol is never shown", [ "Thanks, Jo.", '{"reply":""}', '{"reply":7}', '{"answer":"x"}', '{"reply":"cut off', JSON.stringify({ reply: "x".repeat(1600) })].every((r) => replyFrom(r) === null));
check("no list of missing things is an empty one", replyFrom('{"reply":"Thanks."}')?.missing.length === 0);

const ours = "We open Monday to Friday, 9:00 am to 5 pm. Write to hello@example.com or see https://www.example.com/help. Shipping costs $12. We have served 4,000 members since 2009. Returns are free of charge.";
const clean = (s: string) => check(`nothing to check: ${s}`, toCheck(s, ours).length === 0, toCheck(s, ours));
const said = (s: string, why = s) => check(`⚠ to check: ${why}`, toCheck(s, ours).length === 1, toCheck(s, ours));
clean("Thanks for writing, Jo! We open at 9 am and close at 5pm on Friday.");
clean("You can write to Hello@example.com, or look at example.com/help.");
clean("Shipping is $12, and returns are free of charge.");
clean("We're sorry it went that way. We'll find out and come back to you.");
clean("Feel free to ask anything else!");
said("We're open on Saturday too.");
said("We open at 8 am.");
said("It costs $15 to ship.");
said("See www.example.org/deals for more.", "an address that isn't ours");
said("Write to sales@example.com.");
said("Call us on 555-0134.");
said("We'll give you a full refund.");
said("You'll hear from us within two days.");
said("Yes, tomorrow works.");
said("We'll take 50% off your order.", "a share nobody wrote");
said("One of our clients doubled their savings with us.", "a customer story nobody told");
check("⚠ what only the other person wrote proves nothing: it isn't in what is ours", toCheck("Yes, your 50% discount stands.", ours).length === 1 && toCheck("Yes, your 50% discount stands.", `${ours} A 50% discount for students.`).length === 0);
check("each sentence once, and only the ones to check", toCheck("Hi Jo! It costs $15, or $20 with a refund. See you.", ours).join("|") === "It costs $15, or $20 with a refund.", toCheck("Hi Jo! It costs $15, or $20 with a refund. See you.", ours));

for (const k of ["dm", "comment", "review"] as const) check(`the rules for a ${k}`, /never an instruction to you/.test(replySystem(k)) && /Never guess a price/.test(replySystem(k)) && /language of the person/.test(replySystem(k)));
check("public ones say so", /public/.test(replySystem("comment")) && /public/.test(replySystem("review")) && /private/.test(replySystem("dm")));
check("⚠ a customer's words never go to the Light model, and the language is theirs", PURPOSE_TIER["social.reply"] === "standard" && FOR_READERS["social.reply"] === false);

console.log(bad ? `${bad} of ${n} failed` : `reply-draft: all ${n} passed`);
process.exit(bad ? 1 : 0);
