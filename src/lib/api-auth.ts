import { createHash, randomBytes } from "node:crypto";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { activeWorkspaceIdFor, isPlatformOperator } from "@/lib/acl";
import { hit, tooMany } from "@/lib/rate-limit";
import { ACCESS_PREFIX, connectionOf } from "@/lib/mcp/signin";
import type { Role } from "@prisma/client";

/**
 * Who is calling /api/v1 (E-SEC-16): a workspace API token —
 * `Authorization: Bearer mys_…` — or, from a browser, the signed-in session.
 * The catalogue promised per-workspace tokens and nothing implemented them.
 *
 * Tokens are 24 random bytes, kept only as a sha256; `scope` read allows GET,
 * write allows GET and POST. A session reads as any member and writes as an
 * editor. Every caller is rate-limited (E-SEC-10): a token by itself, a
 * session by its person. A workspace on hold is closed to all of them (`closedTo`).
 */
export const TOKEN_PREFIX = "mys_";

export function newApiToken(): { raw: string; hash: string; prefix: string } {
  const raw = TOKEN_PREFIX + randomBytes(24).toString("base64url");
  return { raw, hash: hashApiToken(raw), prefix: raw.slice(0, TOKEN_PREFIX.length + 6) };
}

export function hashApiToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export type ApiCaller = { workspaceId: string; userId: string | null; via: "token" | "session"; tokenId?: string };

function deny(status: number, error: string): { denied: Response } {
  return { denied: Response.json({ error }, { status }) };
}

/**
 * Why a workspace on hold turns a program away, or null while it is open (2026-12-12). Its people are sent to /on-hold
 * (`requireMembership`); what they connected stops with them, except what the operator connected — they can look in.
 */
async function closedTo(who: "AI apps" | "other programs", workspaceId: string, userId: string | null): Promise<string | null> {
  const { holdSentence, workspaceHold } = await import("@/lib/workspace-hold");
  const hold = await workspaceHold(workspaceId);
  if (!hold) return null;
  const person = userId ? await db.user.findUnique({ where: { id: userId }, select: { email: true } }) : null;
  if (isPlatformOperator(person?.email)) return null;
  return `${holdSentence(hold.reason)} Publisher is closed to ${who} until it opens again. Nothing has been deleted.`;
}

/** ⚠ 423, not 403: Producer Studio reads a 401 or 403 as a bad token and says to make a new one; any other 4xx it shows in our words. */
const ON_HOLD = 423;

/** When the token was last used, written at most once a minute. */
async function touch(token: { id: string; lastUsedAt: Date | null }): Promise<void> {
  if (token.lastUsedAt && Date.now() - token.lastUsedAt.getTime() <= 60_000) return;
  await db.apiToken.update({ where: { id: token.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
}

export async function apiCaller(req: Request, need: "read" | "write"): Promise<{ caller: ApiCaller } | { denied: Response }> {
  const header = req.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
  if (bearer) {
    if (!bearer.startsWith(TOKEN_PREFIX)) return deny(401, "That isn't a MeYouSocial API token.");
    const token = await db.apiToken.findUnique({ where: { tokenHash: hashApiToken(bearer) }, include: { workspace: { select: { deletedAt: true } } } });
    // A deleted workspace's tokens stop with it (E-SEC-14) — and work again if it's restored.
    if (!token || token.revokedAt || token.workspace.deletedAt) return deny(401, "That token isn't valid — it may have been revoked.");
    const closed = await closedTo("other programs", token.workspaceId, token.createdById);
    if (closed) return deny(ON_HOLD, closed);
    if (need === "write" && token.scope !== "write") return deny(403, "This token can only read.");
    const limited = await hit("apiPerUser", `token:${token.id}`);
    if (!limited.ok) return { denied: tooMany(limited.retryAfter) };
    await touch(token);
    return { caller: { workspaceId: token.workspaceId, userId: token.createdById, via: "token", tokenId: token.id } };
  }

  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return deny(401, "Sign in, or send an API token as Authorization: Bearer mys_…");
  const workspaceId = await activeWorkspaceIdFor(userId);
  if (!workspaceId) return deny(403, "You aren't a member of a workspace.");
  const membership = await db.membership.findFirst({ where: { userId, workspaceId, status: "active" }, select: { role: true } });
  if (!membership) return deny(403, "You aren't a member of this workspace.");
  const closed = await closedTo("other programs", workspaceId, userId);
  if (closed) return deny(ON_HOLD, closed);
  if (need === "write" && membership.role === "VIEWER") return deny(403, "Writing needs an editor or an admin.");
  const limited = await hit("apiPerUser", userId);
  if (!limited.ok) return { denied: tooMany(limited.retryAfter) };
  return { caller: { workspaceId, userId, via: "session" } };
}

/** An AI app calling /api/mcp: the workspace its token is for, and the person who made it or signed the app in, whose rights it has. */
export type AgentCaller = {
  workspaceId: string; workspaceName: string; userId: string; userName: string; role: Role;
  /** What the token may do now: "write" only while its maker can still edit. */
  access: "read" | "write";
  tokenId: string; tokenName: string;
  /** The app was signed in on /connect (lib/mcp/signin.ts), rather than given a token someone made. */
  signedIn: boolean;
};

/** The token an AI app sent, in either header apps let people fill in, with or without "Bearer". Never from the address. */
export function agentToken(headers: Headers): string | null {
  const auth = /^(?:Bearer\s+)?(\S+)$/i.exec(headers.get("authorization")?.trim() ?? "")?.[1];
  return auth ?? (headers.get("x-api-key")?.trim() || null);
}

/**
 * Who is calling /api/mcp (2026-12-12). ⚠ A token and nothing else: never the session cookie, or any page a signed-in
 * person opens could work in their workspace. It acts as the person who made it, as they are NOW — it stops when they
 * leave the workspace or delete their account, and only reads once they only view. An app someone signed in comes with a
 * token of its own (`mysa_…`, an hour) that stands for a row of the same table, so everything here holds for it too.
 * A workspace on hold is closed to it, as it is to its people (the operator excepted, as in requireMembership).
 */
export async function agentCaller(headers: Headers): Promise<{ caller: AgentCaller } | { status: 401 | 403 | 429; error: string; retryAfter?: number }> {
  const raw = agentToken(headers);
  if (!raw) return { status: 401, error: "Sign in to Publisher, or send a Publisher API token: “Authorization: Bearer mys_…”. An admin makes one in Publisher under Settings → API tokens." };
  const signedIn = raw.startsWith(ACCESS_PREFIX);
  const gone = {
    status: 401 as const,
    error: signedIn
      ? "This sign-in to Publisher has run out or was ended. Connect again."
      : "That isn't a Publisher token that works: it may have been revoked, or its maker has left the workspace. An admin makes a new one under Settings → API tokens.",
  };
  if (!signedIn && !raw.startsWith(TOKEN_PREFIX)) return gone;
  const token = signedIn
    ? await connectionOf(raw)
    : await db.apiToken.findUnique({ where: { tokenHash: hashApiToken(raw) }, include: { workspace: { select: { name: true, deletedAt: true } } } });
  if (!token || token.revokedAt || token.workspace.deletedAt || !token.createdById) return gone;
  const member = await db.membership.findFirst({
    where: { userId: token.createdById, workspaceId: token.workspaceId, status: "active", user: { deletedAt: null } },
    select: { role: true, user: { select: { name: true, email: true } } },
  });
  if (!member) return gone;
  const closed = await closedTo("AI apps", token.workspaceId, token.createdById);
  if (closed) return { status: 403, error: closed };
  const limited = await hit("apiPerUser", `token:${token.id}`);
  if (!limited.ok) return { status: 429, error: `Too many calls ${signedIn ? "from this app" : "on this token"} in a minute. Wait a moment, then carry on.`, retryAfter: limited.retryAfter };
  await touch(token);
  return {
    caller: {
      workspaceId: token.workspaceId, workspaceName: token.workspace.name, userId: token.createdById, userName: member.user.name ?? member.user.email, role: member.role,
      access: token.scope === "write" && member.role !== "VIEWER" ? "write" : "read", tokenId: token.id, tokenName: token.name, signedIn,
    },
  };
}
