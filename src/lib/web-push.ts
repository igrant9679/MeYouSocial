import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";

/**
 * Web Push, the protocol half (2026-12-30): what a browser's own push service needs to hand a message to one device.
 * Written on node's crypto, no package: RFC 8291 (the message is encrypted for that browser alone, so Google, Mozilla,
 * Apple or Microsoft carry it without reading it), RFC 8188 (its framing) and RFC 8292 (VAPID: who is sending).
 * `npm run eval:device-alerts` checks it against RFC 8291's own worked example. lib/device-alerts.ts decides who gets what.
 */

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushKeys = { publicKey: string; privateKey: string };

const b64 = (b: Buffer) => b.toString("base64url");
const raw = (s: string) => Buffer.from(s, "base64url");

/**
 * The push services browsers use. ⚠ The address comes from a browser and this server posts to it, so it must be one of
 * these and nothing else: never widen it to "any https address".
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/];

export function isPushAddress(endpoint: string): boolean {
  if (endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

/** A browser's keys: an uncompressed P-256 point and 16 random bytes. */
export function isPushTarget(t: PushTarget): boolean {
  const p = raw(t.p256dh);
  if (!isPushAddress(t.endpoint) || p.length !== 65 || p[0] !== 4 || raw(t.auth).length !== 16) return false;
  try {
    const e = createECDH("prime256v1");
    e.generateKeys();
    e.computeSecret(p); // throws for a point that isn't on the curve
    return true;
  } catch {
    return false;
  }
}

export function newPushKeys(): PushKeys {
  const e = createECDH("prime256v1");
  e.generateKeys();
  // A private key is stored without its leading zeros: 32 bytes, always.
  return { publicKey: b64(e.getPublicKey()), privateKey: b64(Buffer.concat([Buffer.alloc(32), e.getPrivateKey()]).subarray(-32)) };
}

/** The encrypted body for one device. `fixed` is for the RFC's worked example only. */
export function sealMessage(message: string, to: Pick<PushTarget, "p256dh" | "auth">, fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const me = createECDH("prime256v1");
  if (fixed) me.setPrivateKey(fixed.privateKey);
  else me.generateKeys();
  const theirs = raw(to.p256dh);
  const mine = me.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);
  const derive = (ikm: Buffer, s: Buffer, info: Buffer, n: number) => Buffer.from(hkdfSync("sha256", ikm, s, info, n));
  const ikm = derive(me.computeSecret(theirs), raw(to.auth), Buffer.concat([Buffer.from("WebPush: info\0"), theirs, mine]), 32);
  const key = derive(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = derive(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const c = createCipheriv("aes-128-gcm", key, nonce);
  // One record; 2 marks the last one.
  const sealed = Buffer.concat([c.update(Buffer.concat([Buffer.from(message), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, sealed]);
}

/** The signed line that says who is sending, good for this push service for 12 hours. */
export function vapidHeader(endpoint: string, keys: PushKeys, subject: string, now = Date.now()): string {
  const part = (o: unknown) => b64(Buffer.from(JSON.stringify(o)));
  const body = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const pub = raw(keys.publicKey);
  const key = createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33, 65)), d: keys.privateKey } });
  return `vapid t=${body}.${b64(sign("sha256", Buffer.from(body), { key, dsaEncoding: "ieee-p1363" }))}, k=${keys.publicKey}`;
}

/** sent: the push service took it. gone: that browser is no longer subscribed, for good. failed: anything else; the device is kept. */
export type PushOutcome = "sent" | "gone" | "failed";

export async function sendPush(to: PushTarget, message: string, keys: PushKeys, subject: string): Promise<PushOutcome> {
  if (!isPushAddress(to.endpoint)) return "failed";
  try {
    const r = await fetch(to.endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: vapidHeader(to.endpoint, keys, subject), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high" },
      body: new Uint8Array(sealMessage(message, to)),
    });
    if (r.ok) return "sent";
    if (r.status === 404 || r.status === 410) return "gone";
    console.warn(`[alerts] ${new URL(to.endpoint).hostname} answered ${r.status}`);
    return "failed";
  } catch (e) {
    console.warn(`[alerts] ${new URL(to.endpoint).hostname}: ${e instanceof Error ? e.message : e}`);
    return "failed";
  }
}
