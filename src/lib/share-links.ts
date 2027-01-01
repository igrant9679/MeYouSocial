import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { storage } from "@/lib/storage";
import { safeFetch } from "@/lib/net/safe-fetch";
import { getBrandKit } from "@/lib/motifs";

/**
 * Share links for someone without an account — a client: a read-only report
 * (kind `report`, E-MEA-14) or one held post to approve (kind `post-approval`,
 * E-SOC-03) — until it expires, is answered, or an admin turns it off.
 *
 * The token in the link is `<linkId>.<signature>`, the signature an HMAC of
 * the id under a key derived from AUTH_SECRET (as two-factor's tokens are).
 * Nothing secret is stored: the row only says what is shared, until when, and
 * how often it was opened; an admin can copy the link again at any time
 * because it's recomputed. ⚠ Rotating AUTH_SECRET turns every link off.
 * ⚠ A link shows ONE report, read-only — never the app, never another report.
 */

export const SHARE_DAYS = [7, 30, 90] as const;
/** How long a client approval link stays open (E-SOC-03). */
export const APPROVAL_DAYS = [3, 7, 14] as const;

function sign(purpose: "share" | "client", what: string): string {
  return createHmac("sha256", `${purpose}:${env.AUTH_SECRET}`).update(what).digest("base64url").slice(0, 32);
}
const signature = (id: string) => sign("share", id);

/** The two parts of a token, or null when it isn't shaped like one. */
function split(token: string): { id: string; sig: string } | null {
  const dot = token.lastIndexOf(".");
  return env.AUTH_SECRET && dot >= 1 ? { id: token.slice(0, dot), sig: token.slice(dot + 1) } : null;
}
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The token for a link id. */
export function shareToken(id: string): string {
  return `${id}.${signature(id)}`;
}

/** The link id a token names, if its signature holds. Pure apart from the key. */
export function verifyShareToken(token: string): string | null {
  const t = split(token);
  return t && same(t.sig, signature(t.id)) ? t.id : null;
}

/**
 * The address of a client's standing page (2026-12-27): `<id>.<signature>` like a link's, signed under its own key so
 * neither kind can be used as the other, and over the page's `linkNo` too, so raising that number turns the old
 * address off. Unlike a link it has no last day; it ends with a new link, or when the client is removed.
 */
export function clientToken(id: string, linkNo: number): string {
  return `${id}.${sign("client", `${id}:${linkNo}`)}`;
}

/** The id a client token names; `openClientPage` then checks its signature against the page's current number. */
export function clientTokenId(token: string): string | null {
  return split(token)?.id ?? null;
}

export function clientTokenHolds(token: string, page: { id: string; linkNo: number }): boolean {
  return same(token, clientToken(page.id, page.linkNo));
}

export type OpenShare = {
  id: string; workspaceId: string; workspaceName: string; kind: string; targetKey: string; label: string | null; expiresAt: Date;
  /** The client whose page it was sent to, if it was. */
  client?: { id: string; linkNo: number } | null;
};

/** The live link a token opens — null when the signature is wrong, the link was turned off, or it expired. */
export async function openShare(token: string): Promise<OpenShare | null> {
  const id = verifyShareToken(token);
  if (!id) return null;
  const link = await db.shareLink.findUnique({ where: { id }, include: { workspace: { select: { name: true, deletedAt: true } }, client: { select: { id: true, linkNo: true } } } });
  if (!link || link.revokedAt || link.expiresAt <= new Date() || link.workspace.deletedAt) return null;
  return { id: link.id, workspaceId: link.workspaceId, workspaceName: link.workspace.name, kind: link.kind, targetKey: link.targetKey, label: link.label, expiresAt: link.expiresAt, client: link.client };
}

/**
 * One approval link for a post or an article (or a link for an article's questions, lib/ask-expert.ts, or to put it on the website, lib/web-handoff.ts), for a client's page or for a single person. Any older open link for the
 * same thing is turned off first, so one answer counts. The caller has checked that it waits and who may send it.
 */
export async function makeApprovalLink(i: { workspaceId: string; kind: "post-approval" | "article-approval" | "article-questions" | "article-handoff" | "team-page" | "customer-story"; targetKey: string; label: string | null; days: number; userId: string; clientId?: string | null }) {
  const [, link] = await db.$transaction([
    db.shareLink.updateMany({ where: { workspaceId: i.workspaceId, kind: i.kind, targetKey: i.targetKey, revokedAt: null }, data: { revokedAt: new Date() } }),
    db.shareLink.create({ data: { workspaceId: i.workspaceId, kind: i.kind, targetKey: i.targetKey, label: i.label, expiresAt: new Date(Date.now() + i.days * 86_400_000), createdById: i.userId, clientId: i.clientId ?? null } }),
  ]);
  return link;
}

/**
 * Who an approval link is for, from a form's `clientId` (one of this workspace's clients) or its `label`. Null when the
 * client it names isn't one of this workspace's: nothing is sent.
 */
export async function readRecipient(workspaceId: string, formData: FormData): Promise<{ clientId: string | null; label: string | null; tells: boolean } | null> {
  const clientId = String(formData.get("clientId") ?? "").trim();
  if (!clientId) return { clientId: null, label: String(formData.get("label") ?? "").trim().slice(0, 80) || null, tells: false };
  const c = await db.clientPage.findFirst({ where: { id: clientId, workspaceId }, select: { id: true, name: true, email: true, notifySince: true } });
  return c ? { clientId: c.id, label: c.name, tells: !!c.email && !!c.notifySince } : null;
}

/**
 * Links for several articles, made together for one person (lib/link-group.ts): one row an article, `groupId` the first
 * one's id. A single article makes an ordinary link. The caller has checked each article and who may send it.
 */
export async function makeGroupLinks(i: { workspaceId: string; kind: "article-questions" | "article-handoff"; targetKeys: string[]; label: string; days: number; userId: string }): Promise<{ id: string; targetKey: string }[]> {
  if (i.targetKeys.length < 2) return Promise.all(i.targetKeys.map((targetKey) => makeApprovalLink({ ...i, targetKey })));
  const now = Date.now();
  const rows = i.targetKeys.map((targetKey) => ({ id: randomUUID(), targetKey }));
  await db.$transaction([
    db.shareLink.updateMany({ where: { workspaceId: i.workspaceId, kind: i.kind, targetKey: { in: i.targetKeys }, revokedAt: null }, data: { revokedAt: new Date(now) } }),
    // A millisecond apart, so they are always listed in the order they were ticked.
    db.shareLink.createMany({ data: rows.map((r, n) => ({ ...r, workspaceId: i.workspaceId, kind: i.kind, label: i.label, groupId: rows[0].id, expiresAt: new Date(now + i.days * 86_400_000), createdById: i.userId, createdAt: new Date(now + n) })) }),
  ]);
  return rows;
}

/** A deleted article's links open nothing: turned off, so they no longer count among the workspace's open ones. */
export const closeArticleLinks = (workspaceId: string, postIds: string[]) =>
  db.shareLink.updateMany({ where: { workspaceId, targetKey: { in: postIds }, kind: { startsWith: "article-" }, revokedAt: null }, data: { revokedAt: new Date() } });

export type Branding = { name: string; color: string; logo: Buffer | null };

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The workspace's own look for what a client sees: its name, its primary
 * colour (hex-checked; else a neutral ink), and its logo as PNG bytes — read
 * through storage (our URLs are session-gated) or fetched from a public host,
 * converted by sharp so any format works, capped in size. No logo → none.
 */
export async function brandingFor(workspaceId: string, workspaceName: string): Promise<Branding> {
  const kit = await getBrandKit(workspaceId).catch(() => null);
  const color = kit?.primaryColor && HEX.test(kit.primaryColor) ? kit.primaryColor : "#15181D";
  let logo: Buffer | null = null;
  const url = kit?.logoUrl?.trim();
  if (url) {
    try {
      let bytes: Buffer | null = null;
      const local = url.match(/^\/(?:uploads|api\/files)\/(.+)$/);
      if (local) bytes = await storage.get(decodeURIComponent(local[1]));
      else if (/^https?:\/\//i.test(url)) {
        const res = await safeFetch(url, { signal: AbortSignal.timeout(10_000) });
        if (res.ok) bytes = Buffer.from(await res.arrayBuffer());
      }
      // ⚠ sharp loads on use, as everywhere else here: a top-level import put a
      // second libvips in the build's prerender worker beside Next's own, and the
      // icon route failed with GLib "invalid property" errors.
      const sharp = (await import("sharp")).default;
      if (bytes && bytes.byteLength < 5 * 1024 * 1024) logo = await sharp(bytes).resize({ width: 600, height: 240, fit: "inside", withoutEnlargement: true }).png().toBuffer();
    } catch {
      logo = null;
    }
  }
  return { name: workspaceName, color, logo };
}
