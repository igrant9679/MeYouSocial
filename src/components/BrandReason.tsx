import type { BrandBreak } from "@/lib/social/brand-check";

/**
 * Why the brand check holds a post (lib/social/brand-check.ts): each rule it breaks, with the post's own words. Drawn on
 * Approvals, the Inbox, the post's page and its editor, so the reason is wherever the post is; and on an article's page, with
 * the sentence (lib/article-brand.ts).
 */
export function BrandReason({ heading, breaks, foot, what = "post" }: { heading: string; breaks: BrandBreak[]; foot?: string; what?: "post" | "article" }) {
  return (
    <div className="rounded-lg px-3 py-2.5 text-sm flex flex-col gap-2 min-w-0" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-brand-reason>
      <b>{heading}</b>
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {breaks.map((b) => (
          <li key={b.rule} className="min-w-0 break-words" data-brand-break>
            <span className="block">Rule: {b.rule}</span>
            <span className="block">{b.quote ? <>In the {what}: <mark className="bg-transparent font-semibold underline" style={{ color: "inherit" }}>{b.quote}</mark></> : `The ${what} leaves this out.`}</span>
            {b.why && <span className="block text-xs">{b.why}</span>}
          </li>
        ))}
      </ul>
      {foot && <span className="text-xs" data-brand-foot>{foot}</span>}
    </div>
  );
}
