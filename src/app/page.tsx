import Link from "next/link";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { BrandLogo } from "@/components/BrandLogo";
import { BRAND, PRODUCT_SHORT, PRODUCT_TAGLINE } from "@/lib/product";
import { env } from "@/lib/env";

export default async function Home() {
  const session = await auth();
  if (session?.user) redirect("/inbox");

  return (
    <div className="flex-1 grid place-items-center p-6">
      <div className="card max-w-lg w-full text-center">
        {/* The owner's lockup (9 December 2026): the mark, then the family name
            small and grey over the product name large and bold. The words are
            live text in the app's face so they follow the light and dark theme. */}
        <div className="mb-3 flex items-center justify-center gap-3" data-lockup>
          <span aria-hidden className="flex-shrink-0"><BrandLogo size={48} /></span>
          <span className="flex flex-col items-start text-left">
            <span className="text-xs font-semibold text-[var(--mute)] leading-none">{BRAND}</span>
            <span className="font-mono text-2xl font-bold tracking-tight leading-none mt-1.5">{PRODUCT_SHORT}</span>
          </span>
        </div>
        <p className="text-sm text-[var(--mute)] mb-6">{PRODUCT_TAGLINE}</p>
        <div className="flex gap-3 justify-center">
          <Link href="/signin" className="btn primary">Sign in</Link>
          {env.ALLOW_OPEN_SIGNUP && <Link href="/signup" className="btn">Create account</Link>}
        </div>
        {!env.ALLOW_OPEN_SIGNUP && (
          <p className="text-xs text-[var(--mute)] mt-6">New here? Open the invitation link your administrator sent you.</p>
        )}
      </div>
    </div>
  );
}
