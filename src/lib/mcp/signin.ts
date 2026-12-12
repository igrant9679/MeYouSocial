import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { AppRefused, askingApp, dropUnusedApps, knownApp, mayReturnTo, onThisComputer, returnAddress, type AskingApp } from "@/lib/mcp/clients";

/**
 * Signing in an AI app (2026-12-12, the owner's "Yes, build it"): OAuth 2.1 for the apps that connect by asking a person
 * to sign in (ChatGPT's own app takes nothing else; Claude can) instead of with a token an admin pastes. The same
 * design as Producer Studio's.
 *
 * An admin says yes on /connect, choosing the workspace and whether it may write. The app gets a code that works once,
 * for five minutes, and trades it, with the secret only it has (PKCE), for a token that lasts an hour and one that renews
 * it. ⚠ What they said yes to is an `ApiToken` row like any token (no token of its own, `clientId` set): the same rights
 * (`agentCaller`), the same list in Settings → API tokens, the same Revoke, the same line in the Audit log. Only hashes of
 * codes and tokens are kept. These tokens open /api/mcp and nothing else: `/api/v1` takes `mys_` ones only.
 */

export const ACCESS_PREFIX = "mysa_";
const RENEW_PREFIX = "mysr_";
const CODE_PREFIX = "mysc_";

export const CODE_MS = 5 * 60_000;
export const ACCESS_MS = 3_600_000;
/** A connection nobody uses for this long signs itself out. */
export const RENEW_MS = 90 * 86_400_000;
/** A renewal whose answer got lost may be asked for again this soon after; later, the token has been copied. */
export const RETRY_MS = 60_000;
/** Used renewal tokens are remembered this long, to notice a copy. */
const REMEMBER_MS = 7 * 86_400_000;
/** Apps signed in to one workspace at once. */
export const CONNECTIONS_MAX = 20;

export const SCOPES = ["read", "write"] as const;
export type Access = (typeof SCOPES)[number];
const scopeText = (a: Access) => (a === "write" ? "read write" : "read");

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const secret = (prefix: string) => prefix + randomBytes(32).toString("base64url");

/** What the standard calls a problem, and what to say about it. */
export class SignInError extends Error {
  constructor(
    readonly code: "invalid_request" | "invalid_grant" | "unsupported_grant_type" | "unsupported_response_type" | "invalid_target" | "access_denied",
    message: string,
  ) {
    super(message);
  }
}

// ── Asking ──────────────────────────────────────────────────────────────────

export type SignInAsk = {
  app: AskingApp;
  redirectUri: string;
  state: string | null;
  challenge: string;
  /** The app asked to read only. */
  readOnly: boolean;
};

/** Where to send a person back to: the app's address with the answer, and who answered (RFC 9207). */
export function backTo(redirectUri: string, issuer: string, answer: Record<string, string | null | undefined>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries({ ...answer, iss: issuer })) if (v !== null && v !== undefined) u.searchParams.set(k, v);
  return u.href;
}

/** The same server, however the app wrote it (a trailing slash is the same place). */
export const sameServer = (given: string | null, resource: string): boolean => given === null || given.replace(/\/+$/, "") === resource;

/**
 * Reads what the app asked for. Throws AppRefused when the person can't be sent back (an unknown app, an address it never
 * gave): that is only ever said on our own page. Anything else wrong comes back as `problem`, which the app is told.
 */
export async function readAsk(q: URLSearchParams, resource: string): Promise<{ ask: SignInAsk; problem: SignInError | null }> {
  if ([...q.keys()].some((k, i, all) => all.indexOf(k) !== i)) throw new AppRefused("The link that brought you here says something twice, so Publisher can't tell what the app wants. Start again from the app.");
  const app = await askingApp(q.get("client_id"));
  const redirectUri = q.get("redirect_uri") ?? (app.redirectUris.length === 1 ? app.redirectUris[0] : null);
  if (!redirectUri || !mayReturnTo(redirectUri, app.redirectUris)) throw new AppRefused("This app asked to send you to an address it never gave, so Publisher stopped here.");
  const challenge = q.get("code_challenge") ?? "";
  const scopes = (q.get("scope") ?? "").split(" ").filter((s) => (SCOPES as readonly string[]).includes(s));
  const problem =
    q.get("response_type") !== "code" ? new SignInError("unsupported_response_type", "Only response_type=code works here")
    : !/^[A-Za-z0-9_-]{43}$/.test(challenge) || q.get("code_challenge_method") !== "S256" ? new SignInError("invalid_request", "A code_challenge made with S256 is needed")
    : !sameServer(q.get("resource"), resource) ? new SignInError("invalid_target", `This server only signs apps in to ${resource}`)
    : null;
  return { ask: { app, redirectUri, state: q.get("state"), challenge, readOnly: scopes.length > 0 && !scopes.includes("write") }, problem };
}

/** Who the page says is asking. `host` is the one thing the app can't make up; `known` is set for the apps we know by it. */
export function whoAsks(ask: SignInAsk): { says: string; host: string; local: boolean; known: string | null } {
  const host = returnAddress(ask.redirectUri)!.hostname;
  return { says: ask.app.name, host, local: onThisComputer(host), known: knownApp(host) };
}

/** Live connections in a workspace: apps signed in, not tokens. */
const connected = (workspaceId: string) => ({ workspaceId, clientId: { not: null }, revokedAt: null });

/** Whether one more app may sign in to this workspace. */
export async function roomFor(workspaceId: string): Promise<boolean> {
  return (await db.apiToken.count({ where: connected(workspaceId) })) < CONNECTIONS_MAX;
}

/**
 * An admin said yes: a code for the app, good once and for five minutes. ⚠ Whoever calls this has checked that they are
 * an admin of that workspace, now (`requireRole("ADMIN", workspaceId)`).
 */
export async function sayYes(ask: SignInAsk, o: { userId: string; workspaceId: string; access: Access; now?: Date }): Promise<string> {
  const now = o.now ?? new Date();
  await sweepSignIns(now);
  const code = secret(CODE_PREFIX);
  await db.mcpSignInCode.create({
    data: {
      hash: sha256(code), clientId: ask.app.id, clientName: ask.app.name, clientHost: whoAsks(ask).host, redirectUri: ask.redirectUri, challenge: ask.challenge,
      userId: o.userId, workspaceId: o.workspaceId, scope: ask.readOnly ? "read" : o.access, expiresAt: new Date(now.getTime() + CODE_MS),
    },
  });
  await db.mcpClient.updateMany({ where: { id: ask.app.id }, data: { usedAt: now } });
  return code;
}

// ── Tokens ──────────────────────────────────────────────────────────────────

export type SignInTokens = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

async function issue(tx: Tx, apiTokenId: string, access: Access, now: Date): Promise<SignInTokens> {
  const a = secret(ACCESS_PREFIX), r = secret(RENEW_PREFIX);
  await tx.mcpSignInToken.createMany({
    data: [
      { hash: sha256(a), apiTokenId, kind: "access", expiresAt: new Date(now.getTime() + ACCESS_MS) },
      { hash: sha256(r), apiTokenId, kind: "refresh", expiresAt: new Date(now.getTime() + RENEW_MS) },
    ],
  });
  return { access_token: a, token_type: "Bearer", expires_in: ACCESS_MS / 1000, refresh_token: r, scope: scopeText(access) };
}

/** Their role in the workspace now, or null: gone, deleted, or the workspace is. */
async function roleNow(userId: string | null, workspaceId: string) {
  if (!userId) return null;
  const m = await db.membership.findFirst({ where: { userId, workspaceId, status: "active", user: { deletedAt: null }, workspace: { deletedAt: null } }, select: { role: true } });
  return m?.role ?? null;
}

function verifierFits(verifier: string, challenge: string): boolean {
  const a = createHash("sha256").update(verifier).digest(), b = Buffer.from(challenge, "base64url");
  return a.length === b.length && timingSafeEqual(a, b);
}

const GONE = "This sign-in has ended. Connect again.";

/** The code for tokens. A code used twice was copied on its way, so what it opened closes. */
export async function redeemCode(f: URLSearchParams, resource: string, now = new Date()): Promise<SignInTokens> {
  const code = f.get("code"), verifier = f.get("code_verifier"), clientId = f.get("client_id");
  if (!code || !verifier || !clientId) throw new SignInError("invalid_request", "code, code_verifier and client_id are needed");
  const hash = sha256(code);
  const row = await db.mcpSignInCode.findUnique({ where: { hash } });
  if (!row || row.clientId !== clientId) throw new SignInError("invalid_grant", "This code isn't one of ours");
  if (row.usedAt) {
    if (row.apiTokenId) await endConnection(row.apiTokenId, "copied");
    throw new SignInError("invalid_grant", "This code was used already");
  }
  if (row.expiresAt <= now) throw new SignInError("invalid_grant", "This code has run out. Connect again.");
  const uri = f.get("redirect_uri");
  if (uri !== null && uri !== row.redirectUri) throw new SignInError("invalid_grant", "redirect_uri isn't the one this code was sent to");
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !verifierFits(verifier, row.challenge)) throw new SignInError("invalid_grant", "code_verifier doesn't fit");
  if (!sameServer(f.get("resource"), resource)) throw new SignInError("invalid_target", `This server only signs apps in to ${resource}`);
  // Connecting an app is an admin's to do, so they still have to be one when it happens.
  if ((await roleNow(row.userId, row.workspaceId)) !== "ADMIN") throw new SignInError("invalid_grant", GONE);
  const access: Access = row.scope === "write" ? "write" : "read";
  const { id, tokens } = await db.$transaction(async (tx) => {
    // Whoever marks it first has it; a second try at the same moment finds nothing to mark.
    const mine = await tx.mcpSignInCode.updateMany({ where: { hash, usedAt: null }, data: { usedAt: now } });
    if (!mine.count) throw new SignInError("invalid_grant", "This code was used already");
    const t = await tx.apiToken.create({ data: { workspaceId: row.workspaceId, name: row.clientName, prefix: "", scope: access, createdById: row.userId, clientId: row.clientId, clientHost: row.clientHost } });
    await tx.mcpSignInCode.update({ where: { hash }, data: { apiTokenId: t.id } });
    return { id: t.id, tokens: await issue(tx, t.id, access, now) };
  });
  // Tells the workspace's other admins too (lib/security-notices.ts).
  await writeAudit({ workspaceId: row.workspaceId, actorId: row.userId, action: "ai_app.connected", entityType: "api_token", entityId: id, meta: { name: row.clientName, host: row.clientHost, scope: access } });
  return tokens;
}

/** New tokens for a renewal token, which then stops working. One used again later has been copied: the connection ends. */
export async function renew(f: URLSearchParams, resource: string, now = new Date()): Promise<SignInTokens> {
  const token = f.get("refresh_token");
  if (!token) throw new SignInError("invalid_request", "refresh_token is needed");
  const hash = sha256(token);
  const row = await db.mcpSignInToken.findUnique({ where: { hash }, include: { apiToken: true } });
  const c = row?.apiToken;
  if (!row || !c || row.kind !== "refresh" || row.expiresAt <= now || c.revokedAt || c.clientId !== f.get("client_id")) throw new SignInError("invalid_grant", GONE);
  if (!sameServer(f.get("resource"), resource)) throw new SignInError("invalid_target", `This server only signs apps in to ${resource}`);
  if (row.usedAt && now.getTime() - row.usedAt.getTime() > RETRY_MS) {
    await endConnection(c.id, "copied");
    throw new SignInError("invalid_grant", "This sign-in was used from two places, so Publisher ended it. Connect again.");
  }
  const role = await roleNow(c.createdById, c.workspaceId);
  if (!role) throw new SignInError("invalid_grant", GONE);
  return db.$transaction(async (tx) => {
    await tx.mcpSignInToken.updateMany({ where: { hash, usedAt: null }, data: { usedAt: now } });
    await tx.mcpSignInToken.deleteMany({ where: { apiTokenId: c.id, OR: [{ expiresAt: { lt: now } }, { usedAt: { lt: new Date(now.getTime() - REMEMBER_MS) } }] } });
    return issue(tx, c.id, c.scope === "write" && role !== "VIEWER" ? "write" : "read", now);
  });
}

/** Ends a connection and its tokens with it, once; the row stays as the record. Nobody here did it, so no actor. */
async function endConnection(id: string, why: "copied" | "app"): Promise<void> {
  const ended = await db.apiToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
  await db.mcpSignInToken.deleteMany({ where: { apiTokenId: id } });
  if (!ended.count) return;
  const t = await db.apiToken.findUnique({ where: { id }, select: { workspaceId: true, name: true, clientHost: true } });
  if (t) await writeAudit({ workspaceId: t.workspaceId, actorId: null, action: "ai_app.signed_out", entityType: "api_token", entityId: id, meta: { name: t.name, host: t.clientHost, why } });
}

/** The app signs itself out with either of its tokens (RFC 7009). Says nothing about whether there was one. */
export async function signOutApp(f: URLSearchParams): Promise<void> {
  const token = f.get("token");
  if (!token) throw new SignInError("invalid_request", "token is needed");
  const row = await db.mcpSignInToken.findUnique({ where: { hash: sha256(token) }, select: { apiToken: { select: { id: true, clientId: true } } } });
  const clientId = f.get("client_id");
  if (row && (clientId === null || clientId === row.apiToken.clientId)) await endConnection(row.apiToken.id, "app");
}

/** The connection a signed-in app's token is for, if the token still works. Its own checks are `agentCaller`'s. */
export async function connectionOf(raw: string, now = new Date()) {
  const row = await db.mcpSignInToken.findUnique({ where: { hash: sha256(raw) }, include: { apiToken: { include: { workspace: { select: { name: true, deletedAt: true } } } } } });
  return row && row.kind === "access" && row.expiresAt > now ? row.apiToken : null;
}

const SWEEP_EVERY_MS = 10 * 60_000;
let swept = 0;

/** Clears what has run out: old codes, apps nobody said yes to, and connections unused so long they can't renew. */
export async function sweepSignIns(now = new Date(), force = false): Promise<void> {
  if (!force && now.getTime() - swept < SWEEP_EVERY_MS) return;
  swept = now.getTime();
  try {
    await db.mcpSignInCode.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 86_400_000) } } });
    await dropUnusedApps(now);
    await db.apiToken.updateMany({ where: { clientId: { not: null }, revokedAt: null, tokens: { none: { kind: "refresh", expiresAt: { gt: now } } } }, data: { revokedAt: now } });
    await db.mcpSignInToken.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date(now.getTime() - REMEMBER_MS) } }, { apiToken: { revokedAt: { not: null } } }] } });
  } catch (e) {
    console.warn("[mcp sign-in] clearing old sign-ins failed:", e instanceof Error ? e.message : e);
  }
}
