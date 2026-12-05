import nodemailer from "nodemailer";
import { env } from "@/lib/env";
import { getSmtpConfig } from "./config";
import { PRODUCT } from "@/lib/product";

// Email interface. Used for invitations, verifications, password resets,
// and Agent Mode completion notices.
//
// Routing:
//   1. SMTP config stored in DB (admin sets via /admin/email) — preferred.
//   2. SMTP env vars (legacy / fallback).
//   3. Mock — logs to console.
// Any send-time failure logs the error and falls back to mock so the app
// never crashes from a misconfigured outbound mail server.

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text?: string;
};

export interface EmailProvider {
  send(message: EmailMessage): Promise<{ id: string; mocked?: boolean }>;
}

// Fail fast instead of hanging on a blocked port. Many hosts (Railway included
// on some plans) block OUTBOUND SMTP on 25/465/587 — without these a bad/blocked
// connection hangs for minutes and surfaces as a vague timeout.
const SMTP_TIMEOUTS = {
  connectionTimeout: 12_000,
  greetingTimeout: 12_000,
  socketTimeout: 20_000,
} as const;

/**
 * Turn a raw nodemailer/socket error into a human diagnosis. The `.code` on the
 * error is far more useful than the message — surface it and what it means.
 */
export function describeSmtpError(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; command?: string; message?: string };
  const code = err?.code ?? "";
  const base = err?.message ?? String(e);
  if (code === "ETIMEDOUT" || code === "ESOCKET" || code === "ECONNECTION" || code === "EDNS") {
    return `Couldn't reach the mail server (${code || "timeout"}). The host is unreachable, the port is wrong, or — most commonly on cloud hosts like Railway — outbound SMTP is blocked. Try port 587 (STARTTLS, TLS off) or 465 (TLS on); if both time out, the platform is blocking SMTP and you'll need an email API provider (Resend/SendGrid/Postmark over HTTPS) instead. [${base}]`;
  }
  if (code === "ECONNREFUSED") {
    return `The server refused the connection (ECONNREFUSED) — usually the wrong port. Use 587 with TLS off (STARTTLS) or 465 with TLS on. [${base}]`;
  }
  if (code === "EAUTH" || err?.responseCode === 535) {
    return `The server rejected the username/password (EAUTH). Check the mailbox credentials — username is usually the full email address. [${base}]`;
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return `The SMTP host name couldn't be resolved (${code}). Double-check the host (e.g. mail.yourdomain.com). [${base}]`;
  }
  return base;
}

const mock: EmailProvider = {
  async send(message) {
    const id = "mock-" + Math.random().toString(36).slice(2, 10);
    console.log("📧 [mock email]", id, "→", message.to, "\n  subject:", message.subject);
    return { id, mocked: true };
  },
};

async function buildSmtpTransport(workspaceId?: string) {
  // Prefer the workspace's own config, then the platform's DB config.
  const cfg = await getSmtpConfig(workspaceId);
  if (cfg) {
    return {
      transport: nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
        ...SMTP_TIMEOUTS,
      }),
      from: cfg.fromName ? `"${cfg.fromName}" <${cfg.fromEmail}>` : cfg.fromEmail,
      source: "db" as const,
    };
  }
  // Env-var fallback.
  const host = process.env.SMTP_HOST;
  if (host) {
    return {
      transport: nodemailer.createTransport({
        host,
        port: Number(process.env.SMTP_PORT ?? 587),
        secure: process.env.SMTP_SECURE === "true",
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
        ...SMTP_TIMEOUTS,
      }),
      from: env.EMAIL_FROM,
      source: "env" as const,
    };
  }
  return null;
}

/**
 * Multi-tenant sender. Delivery order for a workspace's mail (notifications,
 * invitations, the digest, scheduled reports):
 *   1. Unipile — a connected mailbox, sent over HTTPS. This is the ONLY path
 *      that actually delivers on Railway (SMTP egress blocked). Which mailbox:
 *      the PLATFORM's notification mailbox when the operator set one
 *      (Settings → Email, 2026-11-30) — unless it lets workspaces with their own
 *      keep theirs — else this workspace's own (lib/unipile/accounts.ts
 *      `notificationSender`).
 *   2. SMTP — the workspace's own creds, else the platform's (works only where
 *      the host permits outbound SMTP).
 *   3. Mock — console log.
 * Without a workspace (app mail: password reset / verification) step 1 is the
 * platform's mailbox only, and only while it sends for every workspace.
 */
export function emailFor(workspaceId?: string): EmailProvider {
  return {
    async send(message) {
      // 1) Unipile-connected mailbox (preferred; HTTPS, not blocked).
      {
        try {
          const [{ unipileConfigured, sendEmailViaUnipile }, { notificationSender }] = await Promise.all([
            import("@/lib/unipile"),
            import("@/lib/unipile/accounts"),
          ]);
          if (await unipileConfigured()) {
            const sender = await notificationSender(workspaceId);
            if (sender) {
              const id = await sendEmailViaUnipile({
                accountId: sender.accountId,
                to: [{ identifier: message.to }],
                subject: message.subject,
                html: message.html,
              });
              return { id };
            }
          }
        } catch (e) {
          console.warn("[email] Unipile send failed → trying SMTP/mock:", e instanceof Error ? e.message : e);
        }
      }
      // 2) SMTP (mostly a no-op on Railway) → 3) mock.
      try {
        const t = await buildSmtpTransport(workspaceId);
        if (!t) return mock.send(message);
        const info = await t.transport.sendMail({
          from: t.from,
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
        });
        return { id: info.messageId };
      } catch (e) {
        console.warn("[email] SMTP send failed → falling back to mock:", e instanceof Error ? e.message : e);
        return mock.send(message);
      }
    },
  };
}

export const email: EmailProvider = emailFor();

/**
 * App mail for one person (password reset, verification): sent from the
 * connected mailbox of a workspace they belong to — the only route that
 * delivers on Railway. Without a workspace it fell to blocked SMTP and then
 * the mock while the page said the link was on its way (SHL-01). No mailbox
 * among their workspaces → SMTP/mock as before, and `mocked` says so.
 * Deliberately never another company's mailbox: a stranger's reset would
 * name it — except the platform's notification mailbox, which the operator
 * chose to send for everyone (2026-11-30): it goes first when set.
 * When the operator limited that mailbox to some workspaces (2026-12-05), a
 * person's app mail goes from whatever sends their first workspace's
 * notifications that has a sender — the platform's for a workspace on the
 * list, the workspace's own otherwise.
 */
export async function appEmailFor(userEmail: string): Promise<EmailProvider> {
  return emailFor(await appMailWorkspace(userEmail));
}

/** The workspace whose sender a person's app mail goes through; undefined = the platform's mailbox, or none. */
export async function appMailWorkspace(userEmail: string): Promise<string | undefined> {
  const { db } = await import("@/lib/db");
  const { notificationSender, platformEmailSender } = await import("@/lib/unipile/accounts");
  const platform = await platformEmailSender().catch(() => null);
  if (platform && platform.workspaceIds === null) return undefined;
  const memberships = await db.membership.findMany({
    where: { status: "active", workspace: { deletedAt: null }, user: { email: { equals: userEmail.trim(), mode: "insensitive" } } },
    orderBy: { createdAt: "asc" },
    select: { workspaceId: true },
  });
  for (const m of memberships) {
    if (await notificationSender(m.workspaceId).catch(() => null)) return m.workspaceId;
  }
  return undefined;
}

/**
 * Send a one-shot test email using the given config (does NOT touch the saved one).
 * Used by the admin "Send test email" button so admins can verify settings BEFORE saving.
 */
export async function sendTestEmail(opts: {
  host: string; port: number; secure: boolean; user: string; pass: string;
  fromName: string; fromEmail: string; to: string;
}): Promise<{ ok: true; messageId: string } | { ok: false; error: string }> {
  try {
    const transport = nodemailer.createTransport({
      host: opts.host,
      port: opts.port,
      secure: opts.secure,
      auth: opts.user ? { user: opts.user, pass: opts.pass } : undefined,
      ...SMTP_TIMEOUTS,
    });
    const info = await transport.sendMail({
      from: opts.fromName ? `"${opts.fromName}" <${opts.fromEmail}>` : opts.fromEmail,
      to: opts.to,
      subject: `${PRODUCT} SMTP test ✓`,
      html: `<p>If you're reading this, SMTP is working.</p>
             <p style="color:#888;font-size:12px;font-family:monospace">Sent from ${opts.host}:${opts.port}${opts.secure ? " (TLS)" : ""}</p>`,
    });
    return { ok: true, messageId: info.messageId };
  } catch (e) {
    return { ok: false, error: describeSmtpError(e) };
  }
}
