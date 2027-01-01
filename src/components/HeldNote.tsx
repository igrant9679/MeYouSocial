import Link from "next/link";

/** Where a setting is changed when this workspace uses another one's (lib/settings-shares.ts). In place of the control. */
export function HeldNote({ from, admin, className = "" }: { from: string; admin: boolean; className?: string }) {
  return (
    <span className={`text-xs text-[var(--mute)] ${className}`} data-held-from={from}>
      Set in <b>{from}</b>, which shares it with this workspace.{" "}
      {admin && <><Link href="/admin/settings#shared-settings" className="underline">What is shared here</Link>.</>}
    </span>
  );
}
