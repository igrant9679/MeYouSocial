import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { requireMembership } from "@/lib/acl";
import { canFollow, roleNeededFor } from "@/lib/role-links";
import { GUIDE_PARTS, guideHref, guidePartIndex, partOfLine, shortTime, type GuideBlock } from "@/lib/help-guide";
import { AskElsieButton } from "@/components/AskElsieButton";

// The owner's guide (2026-12-07, the owner's "Build Help", from "The owner's guide" mock-up): its nine parts listed
// on the left, one part on screen at a time (/help/guide?part=daily), each routine step with a button to its page,
// the processes and the troubleshooting folded. Ask Elsie is the one main button. The words are in lib/help-guide.ts;
// it replaced one long page of nine cards. Editors and viewers read it too, so a step's page they can't open says
// whose it is instead of bouncing (SHL-07).

export const metadata = { title: "Owner's guide — MeYouSocial Publisher" };

const TAB = "inline-flex items-center min-h-11 px-3.5 border-b-[3px] text-sm no-underline";
const SMALL = "btn sm inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 no-underline whitespace-nowrap";
const NAV_BTN = "btn inline-flex items-center gap-1.5 min-h-11 no-underline";

export default async function GuidePage({ searchParams }: { searchParams: Promise<{ part?: string }> }) {
  const sp = await searchParams;
  const { membership: { role } } = await requireMembership();
  const at = guidePartIndex(sp.part);
  const part = GUIDE_PARTS[at];
  const prev = at > 0 ? at - 1 : null;
  const next = at < GUIDE_PARTS.length - 1 ? at + 1 : null;
  // Each step's number: how many steps come before it, and it.
  const stepNo = part.blocks.map((_, i) => part.blocks.slice(0, i + 1).filter((b) => b.kind === "step").length);

  const partsList = (
    <ol className="m-0 p-0 list-none flex flex-col gap-0.5">
      {GUIDE_PARTS.map((x, i) => (
        <li key={x.slug}>
          <Link
            href={guideHref(i)}
            aria-current={i === at ? "page" : undefined}
            className={`flex items-center gap-2.5 min-h-11 px-2.5 py-1 rounded-lg text-sm leading-tight text-[var(--ink)] no-underline ${i === at ? "font-bold bg-[var(--accent-soft)]" : "font-semibold hover:bg-[var(--zebra)]"}`}
            data-guide-part={x.slug}
          >
            <span
              className="w-[22px] h-[22px] shrink-0 rounded-full grid place-items-center text-2xs font-bold"
              style={i === at ? { background: "var(--accent-on)", color: "var(--card)" } : { background: "var(--zebra)", color: "var(--slate)" }}
            >
              {i + 1}
            </span>
            <span className="flex-1">{x.title}</span>
            {x.minutes && <span className="text-xs font-semibold text-[var(--slate)] whitespace-nowrap">{shortTime(x.minutes)}</span>}
          </Link>
        </li>
      ))}
    </ol>
  );

  const drawn = (b: GuideBlock, i: number) => {
    if (b.kind === "p") return <p key={i} className="m-0 text-base leading-[1.65]">{b.text}</p>;
    if (b.kind === "sub") {
      return (
        <div key={i} className="flex flex-col gap-1 px-3.5 py-3 rounded-xl bg-[var(--zebra)]">
          <h3 className="m-0 text-sm font-bold">{b.title}</h3>
          <p className="m-0 text-sm leading-relaxed">{b.text}</p>
        </div>
      );
    }
    if (b.kind === "fold") {
      return (
        <details key={i} className="group border border-[var(--line)] rounded-xl" data-guide-fold>
          <summary className="flex items-center gap-2.5 min-h-12 px-3.5 py-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <span className="flex-1 text-sm font-bold">{b.title}</span>
            <ChevronDown className="w-4 h-4 text-[var(--slate)] transition group-open:rotate-180" aria-hidden />
          </summary>
          <p className="m-0 px-3.5 pb-3 text-sm leading-relaxed text-[var(--ink)]">{b.text}</p>
        </details>
      );
    }
    return (
      <div key={i} className="flex flex-wrap items-start gap-3 py-2.5 border-t border-[var(--line)]" data-guide-step>
        <span className="w-7 h-7 shrink-0 rounded-full grid place-items-center text-sm font-bold bg-[var(--accent-soft)] text-[var(--accent-on)]">{stepNo[i]}</span>
        <div className="flex-[1_1_18rem] min-w-0 flex flex-col gap-0.5">
          <span className="text-sm font-bold">{b.title}</span>
          <span className="text-sm leading-normal text-[var(--ink)]">{b.text}</span>
        </div>
        {b.link && (canFollow(b.link.href, role) ? (
          <Link href={b.link.href} className={SMALL}>{b.link.label}</Link>
        ) : (
          <span className="text-xs text-[var(--slate)] self-center" title={`Only ${roleNeededFor(b.link.href) === "ADMIN" ? "an admin" : "an editor or admin"} can open this`}>
            {b.link.label}: {roleNeededFor(b.link.href) === "ADMIN" ? "an admin's page" : "for editors"}
          </span>
        ))}
        {b.ask && <AskElsieButton words={b.ask} className={SMALL}>Ask Elsie</AskElsieButton>}
      </div>
    );
  };

  return (
    <div className="w-full flex flex-col gap-3.5" data-guide-page>
      <nav aria-label="Help" className="flex flex-wrap items-stretch gap-0.5 border-b border-[var(--line-2)]">
        <Link href="/help" className={`${TAB} border-transparent font-semibold text-[var(--slate)]`}>Help</Link>
        <span aria-current="page" className={`${TAB} border-[var(--accent)] font-bold text-[var(--ink)]`}>Owner&apos;s guide</span>
        <Link href="/help?cat=whats-new" className={`${TAB} border-transparent font-semibold text-[var(--slate)]`}>What&apos;s new</Link>
        <span className="flex-1" />
        <div className="flex items-center pb-1.5">
          <AskElsieButton className="btn primary min-h-11 px-4 font-bold" data="primary">Ask Elsie</AskElsieButton>
        </div>
      </nav>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="font-mono text-2xl font-bold m-0">The owner&apos;s guide</h1>
        <p className="m-0 text-sm text-[var(--slate)]">How the app works, and what looking after it takes. About fifteen minutes to read; Elsie knows all of it.</p>
      </div>

      <div className="flex flex-wrap items-start gap-3.5">
        {/* A phone gets the list folded, so the part itself is the first thing on screen. */}
        <details className="card !p-1.5 w-full md:hidden group">
          <summary className="flex items-center gap-2.5 min-h-11 px-2.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <span className="flex-1 text-sm font-bold">All {GUIDE_PARTS.length} parts</span>
            <ChevronDown className="w-4 h-4 text-[var(--slate)] transition group-open:rotate-180" aria-hidden />
          </summary>
          <nav aria-label="Parts of the guide" className="pt-1">{partsList}</nav>
        </details>
        <nav aria-label="Parts of the guide" className="card !p-2 hidden md:block flex-[1_1_15rem] max-w-80 md:sticky md:top-4">{partsList}</nav>

        <article aria-labelledby="guide-part-title" className="card flex-[999_1_32rem] min-w-0 flex flex-col gap-3.5 !px-6 !py-5" data-guide-at={part.slug}>
          <div className="flex flex-col gap-1 max-w-[720px]">
            <span className="text-xs font-bold text-[var(--slate)]">{partOfLine(at)}</span>
            <h2 id="guide-part-title" className="m-0 text-xl font-bold leading-tight">{part.title}</h2>
            {part.lede && <p className="m-0 text-sm text-[var(--slate)]">{part.lede}</p>}
          </div>
          <div className="flex flex-col gap-3 max-w-[720px]">{part.blocks.map(drawn)}</div>
          <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[var(--line)] max-w-[720px]">
            {prev !== null && (
              <Link href={guideHref(prev)} className={NAV_BTN} data-guide-prev>
                <ChevronLeft className="w-4 h-4" aria-hidden /> {GUIDE_PARTS[prev].title}
              </Link>
            )}
            <span className="flex-1" />
            {next !== null ? (
              <Link href={guideHref(next)} className={NAV_BTN} data-guide-next>
                Next: {GUIDE_PARTS[next].title} <ChevronRight className="w-4 h-4" aria-hidden />
              </Link>
            ) : (
              <Link href="/help" className={NAV_BTN}>Back to Help</Link>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}
