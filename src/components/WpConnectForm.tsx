"use client";

import { useActionState } from "react";
import { connectWordPressAction } from "@/app/actions/blog-wp";
import { SubmitButton } from "@/components/SubmitButton";

/** What a refused connection comes back with: why, and what was typed. ⚠ Never the password. */
export type WpRefused = { error: string; baseUrl: string; username: string };

export function WpConnectForm({ baseUrl, username, connected }: { baseUrl: string; username: string; connected: boolean }) {
  const [no, action] = useActionState(connectWordPressAction, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="text-sm flex flex-col gap-1">
        <span className="text-xs font-semibold">The site&apos;s address (https)</span>
        <input name="baseUrl" type="url" required placeholder="https://example.com" defaultValue={no?.baseUrl ?? baseUrl} className="w-full" />
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-sm flex flex-col gap-1">
          <span className="text-xs font-semibold">WordPress username</span>
          <input name="username" required defaultValue={no?.username ?? username} className="w-full" />
        </label>
        <label className="text-sm flex flex-col gap-1">
          <span className="text-xs font-semibold">Application password{connected ? " (type it again to change it)" : ""}</span>
          <input name="appPassword" type="password" required placeholder="xxxx xxxx xxxx xxxx" className="w-full font-code text-xs" autoComplete="off" />
        </label>
      </div>
      <p className="text-xs text-[var(--mute)] m-0">Make one in WordPress under Users → Profile → Application Passwords. It is stored encrypted, and the connection is tested when you save.</p>
      {no && <p className="text-sm m-0 font-semibold" style={{ color: "var(--rose-on)" }} role="alert" data-wp-refused>{no.error}</p>}
      <div><SubmitButton className="btn primary" pendingText="Testing…">Save and test</SubmitButton></div>
    </form>
  );
}
