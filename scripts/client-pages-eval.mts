// One page for each client (2026-12-27): the rules in src/lib/client-pages.ts, the tokens in src/lib/share-links.ts, and
// what a scheduled report says and links to for a client.
//
//   npx tsx scripts/client-pages-eval.mts        (npm run eval:client-pages)
//
// No database. Exit 1 on any failure. Made-up data only.

process.env.AUTH_SECRET = "made-up-secret-for-a-local-check-0123456789";
process.env.DATABASE_URL ??= "postgres://nobody@localhost:1/none";
const C = await import("../src/lib/client-pages");
const { clientToken, clientTokenHolds, clientTokenId, shareToken, verifyShareToken } = await import("../src/lib/share-links");
const { renderReportEmail } = await import("../src/lib/report-pdf");
const { outcomeSentence } = await import("../src/lib/report-schedules");
const { STAGES } = await import("../src/lib/stages");

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`); }
};
const at = (s: string) => new Date(s);
const now = at("2026-12-27T12:00:00Z");
const fmt = (d: Date) => d.toISOString().slice(0, 10);

// ── The address ─────────────────────────────────────────────────────────────
const page = { id: "clientaaaaaa", linkNo: 1 };
const t = clientToken(page.id, 1);
check("a client's token opens its page", clientTokenId(t) === page.id && clientTokenHolds(t, page));
check("a new link turns the old one off", !clientTokenHolds(t, { ...page, linkNo: 2 }) && clientTokenHolds(clientToken(page.id, 2), { ...page, linkNo: 2 }));
check("one client's token never opens another's page", !clientTokenHolds(t, { id: "clientbbbbbb", linkNo: 1 }));
check("a changed signature doesn't open it", !clientTokenHolds(t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"), page));
check("a signature cut short doesn't open it", !clientTokenHolds(t.slice(0, -1), page) && !clientTokenHolds(`${page.id}.`, page));
check("a link's token isn't a page's, nor the reverse", !clientTokenHolds(shareToken(page.id), page) && verifyShareToken(t) === null);
check("a link's token still opens its link", verifyShareToken(shareToken("linkaaaaaaaa")) === "linkaaaaaaaa");
check("no id, no page", clientTokenId("") === null && clientTokenId("abc") === null && clientTokenId(".abc") === null);

// ── What an admin types ─────────────────────────────────────────────────────
check("a name alone is enough", JSON.stringify(C.readClient({ name: "  Acme   Ltd ", email: " " })) === JSON.stringify({ name: "Acme Ltd", email: null }));
check("an email is tidied", (C.readClient({ name: "Acme", email: " Sam@Example.COM " }) as { email: string }).email === "sam@example.com");
check("no name is refused", "error" in C.readClient({ name: " ", email: "" }));
for (const bad of ["sam", "sam@example", "a@b.com, c@d.com", "a@b.com;c@d.com", "Sam <sam@example.com>", "a b@example.com", "a@b.com\nBcc: c@d.com"]) check(`not one address: ${JSON.stringify(bad)}`, "error" in C.readClient({ name: "Acme", email: bad }));

// ── Lists ───────────────────────────────────────────────────────────────────
check("stored lists read strings once; a broken one is empty", C.parseKeys('["a","a",3,"b",""]').join() === "a,b" && C.parseKeys("{").length === 0 && C.parseKeys(null).length === 0 && C.parseKeys('"a"').length === 0);
const item = (linkId: string, plannedAt: string | null, sentAt: string) => ({ linkId, plannedAt: plannedAt ? at(plannedAt) : null, sentAt: at(sentAt) });
const order = C.orderItems([item("late", "2027-01-09T00:00:00Z", "2026-12-01T00:00:00Z"), item("passed", "2026-12-01T00:00:00Z", "2026-12-03T00:00:00Z"), item("none", null, "2026-12-02T00:00:00Z"), item("soon", "2026-12-28T00:00:00Z", "2026-12-26T00:00:00Z")], now).map((i) => i.linkId).join();
check("the soonest planned first; then no time ahead, the oldest sent first", order === "soon,late,none,passed", order);
check("the heading counts", C.waitingLine(0) === "Nothing is waiting for you" && C.waitingLine(1) === "1 thing waits for your answer" && C.waitingLine(3) === "3 things wait for your answer");
check("a row says where it goes and when", C.itemLine({ kind: "post-approval", goesTo: "LinkedIn, Facebook", plannedAt: at("2026-12-30T00:00:00Z") }, now, fmt) === "Post for LinkedIn, Facebook · planned for 2026-12-30");
check("a day that has passed isn't called planned", C.itemLine({ kind: "article-approval", goesTo: "", plannedAt: at("2026-12-01T00:00:00Z") }, now, fmt) === "Article");
check("only known answers are answers", C.isAnswer("approved") && C.isAnswer("changes") && !C.isAnswer("<b>hi</b>") && !C.isAnswer(["approved"]) && !C.isAnswer(null));
const picks = C.readPicks(["post:abcdef123", "article:abcdef456", "post:abcdef123", "post:", "report:abcdef123", "post:../../x", "article:ab c"]);
check("ticks read as kind and id, each once, nothing else", JSON.stringify(picks) === JSON.stringify([{ kind: "post-approval", id: "abcdef123" }, { kind: "article-approval", id: "abcdef456" }]), picks);
check("sending says what happened", C.sentLine("Acme", 3, 0, 0) === "3 items are now on Acme's page." && C.sentLine("Acme", 1, 1, 0) === "1 item is now on Acme's page. 1 wasn't waiting any more, or already went to a client.");
check("the limit is said, never silent", /^Nothing was sent\. 2 were left out, because a workspace can have 50 links/.test(C.sentLine("Acme", 0, 0, 2)), C.sentLine("Acme", 0, 0, 2));
const ended = (o: object) => C.endedLine({ answer: null, answeredAt: null, revokedAt: null, expiresAt: at("2026-12-20T00:00:00Z"), ...o }, now, fmt);
check("how a link ended", ended({ answer: "approved", answeredAt: now, revokedAt: now }) === "approved 2026-12-27" && ended({ revokedAt: now }) === "taken back" && ended({}) === "ran out unanswered");

// ── Reports by email ────────────────────────────────────────────────────────
check("a client is mailed only a ticked report, at an address", C.mayReceive({ email: "s@example.com", reports: '["seo"]' }, "seo") && !C.mayReceive({ email: "s@example.com", reports: '["seo"]' }, "ops") && !C.mayReceive({ email: null, reports: '["seo"]' }, "seo"));
const content = { key: "seo", name: "SEO report", workspaceName: "Example Co", weeks: 8, generated: "27 Dec 2026", sections: [{ title: "Clicks", lines: [{ text: "Clicks: 12" }] }], dataNote: "Made-up figures." } as unknown as Parameters<typeof renderReportEmail>[0];
const theirs = renderReportEmail(content, { origin: "https://app.example", cadence: "weekly", client: { page: "https://app.example/c/tok" } });
const ours = renderReportEmail(content, { origin: "https://app.example", cadence: "weekly" });
for (const [name, body] of [["html", theirs.html], ["text", theirs.text]] as const) {
  check(`the client's ${name} links to their page and its report`, body.includes("https://app.example/c/tok/reports/seo") && body.includes("https://app.example/c/tok/reports/seo/pdf"));
  check(`…never into the app (${name})`, !body.includes("app.example/reports/") && !/sign in to open/.test(body));
  check(`…says who sent it and how to stop (${name})`, /Sent to you by Example Co\. Ask them/.test(body));
}
check("a member's email is as it was", ours.html.includes("https://app.example/reports/seo") && /sign in to open/.test(ours.html) && !/Sent to you by/.test(ours.html + ours.text) && !ours.text.includes("Your page"));
const say = (o: object) => outcomeSentence({ delivered: 0, mocked: 0, failed: 0, dropped: 0, ...o });
check("a send says who was left out", say({ delivered: 1, droppedClients: 1 }) === "Sent to 1 person. One client was left out: removed, without an email, or no longer given this report.", say({ delivered: 1, droppedClients: 1 }));
check("nobody left at all", /^Not sent — nobody it goes to can get it any more\./.test(say({ droppedClients: 2 })));
check("without clients the old sentences stand", say({}) === "Not sent — none of its recipients is still a member of this workspace." && say({ delivered: 2 }) === "Sent to 2 people.");

// ── Where it lives ──────────────────────────────────────────────────────────
const tab = (admin: boolean) => STAGES["/setup"].tabs({ admin, operator: false } as never).some((x) => x.href === C.CLIENTS_PATH);
check("Clients is an admin's Settings tab", tab(true) && !tab(false));
check("the open client is in the address", C.clientsHref("abc") === "/setup/clients?open=abc" && C.clientsHref(null) === "/setup/clients");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
