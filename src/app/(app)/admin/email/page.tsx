import { Mail, CheckCircle2, AlertCircle, Send } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { requireRole, isPlatformOperator } from "@/lib/acl";
import { getSmtpConfig } from "@/lib/email/config";
import { saveSmtpAction, clearSmtpAction, testSmtpAction, savePlatformSenderAction } from "@/app/actions/email-config";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { PLATFORM_SENDER_KEY, notificationSender, parsePlatformSender, platformEmailSender } from "@/lib/unipile/accounts";

// Admin-only: configure the SMTP account the app uses to send invitations,
// verification, password reset, and Agent completion emails. DB-stored settings
// override SMTP_* env vars; if neither is set the app falls back to mock
// (console log) so flows never crash.

type SearchParams = { ok?: string; error?: string; msg?: string; to?: string };

const PRESETS: { label: string; host: string; port: number; secure: boolean; note?: string }[] = [
  { label: "Your own domain (hosted mailbox)", host: "mail.yourdomain.com", port: 465, secure: true, note: "Standard SMTP/IMAP mailbox from cPanel/Plesk/your host — username is usually the full email address; 465 TLS or 587 STARTTLS" },
  { label: "Gmail",           host: "smtp.gmail.com",     port: 465, secure: true,  note: "Use an App Password — your regular Gmail password won't work" },
  { label: "Outlook / 365",   host: "smtp.office365.com", port: 587, secure: false, note: "Port 587 with STARTTLS" },
  { label: "iCloud",          host: "smtp.mail.me.com",   port: 587, secure: false, note: "Use an app-specific password" },
  { label: "SendGrid",        host: "smtp.sendgrid.net",  port: 587, secure: false, note: "User is the literal string 'apikey'; password is your SendGrid API key" },
  { label: "Resend",          host: "smtp.resend.com",    port: 465, secure: true,  note: "User is 'resend'; password is your Resend API key" },
  { label: "Mailgun",         host: "smtp.mailgun.org",   port: 587, secure: false, note: "User/pass from Mailgun → Sending → Domain Settings → SMTP credentials" },
  { label: "Postmark",        host: "smtp.postmarkapp.com", port: 587, secure: false, note: "User and password are both your Postmark Server Token" },
];

export default async function EmailSettingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { workspace, user } = await requireRole("ADMIN");
  const { ok, error, msg, to } = await searchParams;
  // Who actually sends this workspace's notification mail now, and — for the operator — the
  // platform's notification mailbox and every connected mailbox it could be (2026-11-30).
  const operator = isPlatformOperator(user.email);
  const [sender, platform, platformSetting] = await Promise.all([
    notificationSender(workspace.id).catch(() => null),
    platformEmailSender().catch(() => null),
    getSetting(PLATFORM_SENDER_KEY).then(parsePlatformSender, () => null),
  ]);
  const mailboxes = operator
    ? await db.unipileAccount.findMany({
        where: { kind: "email", status: "connected", workspace: { deletedAt: null } },
        orderBy: [{ workspace: { name: "asc" } }, { createdAt: "asc" }],
        select: { id: true, name: true, provider: true, workspace: { select: { name: true } } },
      })
    : [];
  // The form edits THIS workspace's own SMTP (multi-tenant); the platform
  // config/env stays as the fallback for workspaces that never set one.
  const { getWorkspaceSettingRaw } = await import("@/lib/settings");
  const ownRaw = await getWorkspaceSettingRaw(workspace.id, "email:smtp");
  const cfg = ownRaw ? await getSmtpConfig(workspace.id) : null;
  const inherited = !cfg ? await getSmtpConfig() : null;

  return (
    <div className="w-full">
      <div className="flex items-center gap-3 mb-2">
        <span className="w-10 h-10 rounded-xl grid place-items-center" style={{ background: "var(--blue-soft)", color: "var(--blue-on)" }}>
          <Mail className="w-5 h-5" strokeWidth={2.25} />
        </span>
        <div>
          <h1 className="font-mono font-bold text-lg leading-tight">Email (SMTP) settings</h1>
          <p className="text-xs text-[var(--mute)]">
            The account <b>{workspace.name}</b> sends its invitations and notification emails from.
            Saved for this workspace only — other companies on this install never see or use it.
          </p>
        </div>
      </div>

      {ok === "saved"   && <Banner kind="ok"   text="Settings saved. New emails will use the new SMTP server within ~30s." />}
      {ok === "cleared" && <Banner kind="ok"   text="Cleared. The app will fall back to env-var SMTP if configured, otherwise to mock (console log)." />}
      {ok === "sent"    && <Banner kind="ok"   text={`Test email sent to ${to}. Check the inbox (and spam folder).`} />}
      {error === "missing" && <Banner kind="err" text="Host, port, and From email are required." />}
      {error === "notest"  && <Banner kind="err" text="Enter a recipient address before sending a test." />}
      {error === "send"    && <Banner kind="err" text={`Test send failed: ${msg ?? "(no error message)"}.`} />}
      {ok === "sender"     && <Banner kind="ok"  text={platform ? `Notifications for every workspace now go out from ${platform.name ?? "the chosen mailbox"}.` : "No platform mailbox: each workspace sends from its own connected mailbox again."} />}
      {error === "sender"  && <Banner kind="err" text={msg ?? "That couldn't be saved."} />}

      {/* Who sends this workspace's notification mail right now (2026-11-30). */}
      <div className="card mb-4 text-xs leading-relaxed" data-notification-sender>
        <b>Notification emails from {workspace.name} go out from:</b>{" "}
        {sender
          ? sender.platform
            ? <>{sender.name ?? "the platform's mailbox"} — the platform&apos;s notification mailbox, which sends for every workspace.</>
            : <>{sender.name ?? "this workspace's connected mailbox"} — this workspace&apos;s own connected mailbox.</>
          : <>nothing that can deliver: no mailbox is connected under <a href="/admin/connections" className="underline">Settings → Connections</a>, so they fall back to SMTP below{" "}(blocked on this server) and are not sent.</>}
      </div>

      {/* The platform's notification mailbox — the operator's alone. */}
      {operator && (
        <form action={savePlatformSenderAction} id="platform-sender" className="card mb-4 text-xs flex flex-col gap-2 scroll-mt-20" data-platform-sender>
          <div className="font-mono font-bold text-sm">Notifications for every workspace <span className="font-normal text-[var(--mute)]">— platform operator</span></div>
          <p className="m-0 text-[var(--mute)] leading-relaxed">
            One connected mailbox sends every workspace&apos;s notification emails: notices, the digest, scheduled reports,
            invitations, Agent Mode notices, and sign-up verification and password resets. Its Sent folder will hold a copy of
            each, for every workspace.
          </p>
          <label className="flex flex-col gap-0.5">
            <span className="text-[var(--mute)]">Send from</span>
            <select name="account" defaultValue={platformSetting?.id ?? ""} className="border border-[var(--line-2)] rounded-lg p-1.5 text-sm max-w-full">
              <option value="">None — each workspace uses its own connected mailbox</option>
              {mailboxes.map((m) => (
                <option key={m.id} value={m.id}>{m.name ?? "(unnamed mailbox)"} — {m.workspace.name} ({m.provider.toLowerCase()})</option>
              ))}
            </select>
          </label>
          {platformSetting && !platform && (
            <p className="m-0" style={{ color: "var(--rose-on)" }}>The mailbox saved here is no longer connected, so each workspace is using its own. Reconnect it, or pick another.</p>
          )}
          {mailboxes.length === 0 && <p className="m-0 text-[var(--mute)]">No mailbox is connected in any workspace yet — connect one under Settings → Connections first.</p>}
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" name="ownFirst" defaultChecked={platformSetting?.ownFirst ?? false} />
            <span>A workspace with its own connected mailbox keeps sending from it</span>
          </label>
          <div className="flex justify-end">
            <SubmitButton className="btn primary sm" pendingText="Saving…">Save</SubmitButton>
          </div>
        </form>
      )}

      {/* Delivery reality: this host blocks outbound SMTP. Point admins at the
          Unipile path (Settings → Connections), which sends over HTTPS. */}
      <div className="card mb-4 text-xs leading-relaxed" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>
        <p className="mb-1"><strong>Heads-up: this server blocks outbound SMTP.</strong> Direct SMTP sends time out here regardless of the mailbox. The reliable way to send your workspace&apos;s email is to <strong>connect a mailbox under <a href="/admin/connections" className="underline">Settings → Connections</a></strong> — it sends over HTTPS (Gmail, Outlook, or any IMAP mailbox).</p>
        <p>The SMTP form below still works if you later host somewhere that permits outbound SMTP. IMAP isn&apos;t needed — the app only sends.</p>
      </div>

      {/* Presets */}
      <details className="card mb-4">
        <summary className="text-sm font-mono font-bold cursor-pointer">Quick presets (click to expand)</summary>
        <table className="w-full text-xs mt-3">
          <thead className="text-micro uppercase tracking-wider text-[var(--mute)]">
            <tr><th className="text-left py-1">Provider</th><th className="text-left">Host</th><th>Port</th><th>TLS</th><th className="text-left">Note</th></tr>
          </thead>
          <tbody className="font-mono">
            {PRESETS.map((p) => (
              <tr key={p.label} className="border-t border-[var(--line)]">
                <td className="py-1 font-bold">{p.label}</td>
                <td>{p.host}</td>
                <td className="text-center">{p.port}</td>
                <td className="text-center">{p.secure ? "yes" : "STARTTLS"}</td>
                <td className="text-2xs text-[var(--mute)]">{p.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      {/* Main form — used by both Save and Send-test buttons. */}
      <form action={saveSmtpAction} className="card mb-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field name="host"      label="SMTP host"                  required defaultValue={cfg?.host ?? ""}      placeholder="smtp.gmail.com" />
          <Field name="port"      label="Port"               type="number"   required defaultValue={String(cfg?.port ?? 587)} placeholder="587" />
          <Field name="user"      label="Username"                            defaultValue={cfg?.user ?? ""}      placeholder="you@example.com" />
          <Field name="pass"      label={cfg ? "Password (leave empty to keep existing)" : "Password"} type="password" defaultValue="" placeholder="app password or API key" />
          <Field name="fromEmail" label="From address"               required defaultValue={cfg?.fromEmail ?? ""} placeholder="no-reply@yourdomain.com" />
          <Field name="fromName"  label="From name (optional)"                defaultValue={cfg?.fromName ?? ""}  placeholder="MeYouSocial" />
          <label className="flex items-center gap-2 mt-2 md:col-span-2 cursor-pointer">
            <input type="checkbox" name="secure" defaultChecked={cfg?.secure ?? false} />
            <span className="text-xs text-[var(--mute)]">Use implicit TLS (port 465). Leave off for STARTTLS on 587.</span>
          </label>
        </div>
        <div className="flex justify-end gap-2 mt-4 border-t border-[var(--line)] pt-3">
          {cfg && (
            <button formAction={clearSmtpAction} type="submit" className="btn sm" formNoValidate>
              Clear saved config
            </button>
          )}
          <SubmitButton className="btn primary sm">Save settings</SubmitButton>
        </div>

        {/* Test send — formAction lets one form drive two server actions. */}
        <div className="mt-4 pt-4 border-t border-[var(--line)]">
          <h3 className="font-mono font-bold text-xs uppercase tracking-wider text-[var(--mute)] mb-2 flex items-center gap-1.5"><Send className="w-3.5 h-3.5" /> Send a test email</h3>
          <p className="text-xs text-[var(--mute)] mb-2">Uses the values above (no save needed). Leave the password field blank to test with the currently saved password.</p>
          <div className="flex gap-2">
            <input name="testTo" type="email" placeholder="someone@example.com" className="flex-1 border border-[var(--line-2)] rounded-lg p-2 text-sm" />
            <button formAction={testSmtpAction} type="submit" className="btn sm" formNoValidate>Send test</button>
          </div>
        </div>
      </form>

      {!cfg && (
        <div className="card text-xs text-[var(--mute)]">
          <p>
            No SMTP saved for this workspace. Its email currently goes out via{" "}
            {inherited
              ? `the platform's shared SMTP (${inherited.host})`
              : process.env.SMTP_HOST
                ? `env-var SMTP (${process.env.SMTP_HOST})`
                : "the mock provider (emails are logged to the server console, not actually sent)"}
            . Password resets and email verification use the platform&apos;s notification mailbox when the operator has set one.
          </p>
        </div>
      )}
    </div>
  );
}

function Field(props: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string; placeholder?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">{props.label}{props.required && " *"}</span>
      <input
        name={props.name}
        type={props.type ?? "text"}
        required={props.required}
        defaultValue={props.defaultValue}
        placeholder={props.placeholder}
        autoComplete="off"
        className="border border-[var(--line-2)] rounded-lg p-2 text-sm font-mono"
      />
    </label>
  );
}

function Banner({ kind, text }: { kind: "ok" | "err"; text: string }) {
  const ok = kind === "ok";
  return (
    <div className="card mb-4 flex items-start gap-2" style={{ background: ok ? "var(--green-soft)" : "var(--brand-soft)", borderColor: ok ? "var(--green)" : "var(--brand)" }}>
      {ok ? <CheckCircle2 className="w-4 h-4 mt-0.5" style={{ color: "var(--green-on)" }} /> : <AlertCircle className="w-4 h-4 mt-0.5" style={{ color: "var(--brand-on)" }} />}
      <span className="text-sm">{text}</span>
    </div>
  );
}
