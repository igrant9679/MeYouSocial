import Link from "next/link";

/** Beside figures that came from a GA4 property which isn't the website's: why, and who can put it right. */
export function VisitsNotice({ why, admin, className = "" }: { why: string; admin: boolean; className?: string }) {
  return (
    <p className={`m-0 rounded-lg px-3 py-2 text-sm ${className}`} style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-visits-notice>
      {`${why} `}
      {admin ? <Link href="/admin/analytics#ga4-site" className="underline font-semibold">Put it right</Link> : "An admin puts it right under Settings → Analytics."}
    </p>
  );
}
