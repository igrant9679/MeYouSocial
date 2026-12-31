// Alerts on a person's own phone or computer: the message, who may be posted to, and what is said (2026-12-30).
// src/lib/web-push.ts and the pure half of src/lib/device-alerts.ts.
//
//   npx tsx scripts/device-alerts-eval.mts        (npm run eval:device-alerts)
import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { isPushAddress, isPushTarget, newPushKeys, sealMessage, vapidHeader } from "../src/lib/web-push";
import { alertMessage, alertPath, deviceName } from "../src/lib/device-alerts";
import { ALERT_DEFAULT, NOTIFICATION_KINDS } from "../src/lib/notify";
import { isSecretSetting } from "../src/lib/keyring";

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 300)}` : ""}`);
}
const raw = (s: string) => Buffer.from(s, "base64url");

// ── RFC 8291, Appendix A: its own example, byte for byte ──
const ua = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
const sealed = sealMessage("When I grow up, I want to be a watermelon", ua, { salt: raw("DGv6ra1nlYgDCS1FRnbzlw"), privateKey: raw("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw") });
check("the RFC's worked example", sealed.toString("base64url") === "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN", sealed.toString("base64url"));
check("no two messages are sealed alike", !sealMessage("a", ua).equals(sealMessage("a", ua)));

// ── Who is sending ──
const keys = newPushKeys();
check("the key pair has the sizes a browser takes", raw(keys.publicKey).length === 65 && raw(keys.privateKey).length === 32);
const [, t, k] = vapidHeader("https://fcm.googleapis.com/fcm/send/abc", keys, "https://www.meyousocial.com", 1_800_000_000_000).match(/^vapid t=(.+), k=(.+)$/)!;
const [h, b, s] = t.split(".");
const claims = JSON.parse(raw(b).toString()) as { aud: string; exp: number; sub: string };
const pub = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: raw(keys.publicKey).subarray(1, 33).toString("base64url"), y: raw(keys.publicKey).subarray(33).toString("base64url") } });
check("it is signed, and by that key", k === keys.publicKey && verify("sha256", Buffer.from(`${h}.${b}`), { key: pub, dsaEncoding: "ieee-p1363" }, raw(s)));
check("for that service, under a day, no person's address", claims.aud === "https://fcm.googleapis.com" && claims.exp === 1_800_000_000 + 43_200 && !claims.sub.includes("@"));

// ── Where this server may post ──
const good = ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-by3p.notify.windows.com/w/?token=x", "https://web.push.apple.com/x"];
check("the four browsers' services", good.every(isPushAddress), good.filter((g) => !isPushAddress(g)));
const bad = ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://evilpush.apple.com.example/", "https://notify.windows.com@10.0.0.1/", "https://fcm.googleapis.com:8443/x", "https://localhost/x", "https://169.254.169.254/", "https://notpush.apple.com.co/", "https://xpush.apple.com/", "", "x", `https://web.push.apple.com/${"a".repeat(1000)}`];
check("and nowhere else", !bad.some(isPushAddress), bad.filter(isPushAddress));
check("a browser's real keys pass", isPushTarget({ endpoint: good[0], ...ua }));
check("a made-up point, a short secret and a strange address don't", ![{ endpoint: good[0], p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url"), auth: ua.auth }, { endpoint: good[0], p256dh: ua.p256dh, auth: "abc" }, { endpoint: bad[0], ...ua }, { endpoint: good[0], p256dh: "", auth: "" }].some(isPushTarget));

// ── What is said ──
const long = JSON.parse(alertMessage({ title: "T".repeat(400), body: "ж".repeat(4000), url: "/x" })) as { title: string; body: string };
check("a long one is cut, and fits a push service's 4 KB", long.title.length === 120 && long.body.length === 240 && sealMessage(alertMessage({ title: "字".repeat(400), body: "字".repeat(4000), url: "/x" }), ua).length < 4000);
check("pressing it opens the person's own bell row, else the bell", alertPath("abc") === "/notifications/open/abc" && alertPath(null).startsWith("/notifications?"));
const UA: [string, string][] = [
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36", "Chrome on Windows"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36 Edg/143.0", "Edge on Windows"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1", "Safari on iPhone"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", "Safari on iPhone"],
  ["Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36", "Chrome on Android"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0", "Firefox on Mac"],
  ["", "A browser"],
];
check("a device is named so its owner knows it", UA.every(([a, n]) => deviceName(a) === n), UA.map(([a]) => deviceName(a)));

// ── What alerts, and the rules around it ──
check("only what waits for a person alerts by itself", NOTIFICATION_KINDS.filter((n) => ALERT_DEFAULT[n]).join() === "approval_needed,publish_failed,assigned,message,customer_review,mentioned,account_broken", NOTIFICATION_KINDS.filter((n) => ALERT_DEFAULT[n]));
check("Publisher's key pair is a secret at rest", isSecretSetting("push:vapid"));
const sw = readFileSync("public/sw.js", "utf8");
check("the service worker keeps no pages and answers no requests", !/addEventListener\("fetch"|caches\./.test(sw));
check("…and opens this site only, in a window of its own", sw.includes('!url.startsWith("//")') && sw.includes("openWindow(path)") && !sw.includes(".navigate("));
check("signing out of a browser ends its alerts", /async signOut\(\) \{[\s\S]{0,200}forgetThisDevice/.test(readFileSync("src/auth.ts", "utf8")));
check("somebody else signing in there ends the last person's", /async signIn\(\{ user \}\) \{[\s\S]{0,250}forgetSomeoneElsesDevice\(user\.id\)/.test(readFileSync("src/auth.ts", "utf8")));
check("one that replaces another isn't silent, and one with no tag is still allowed", sw.includes("renotify: !!m.tag"));

console.log(`device alerts: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
