import type { ReportContent } from "@/lib/report-pdf";
import type { Branding } from "@/lib/share-links";

/**
 * One report as someone without an account reads it: every section in words, in the workspace's colour and logo. Drawn
 * by a report's own link (`/r/<token>`, E-MEA-14) and by a client's page (`/c/<token>/reports/<key>`, 2026-12-27).
 */
export function SharedReport({ content, brand, pdfHref, foot, back }: { content: ReportContent; brand: Branding; pdfHref: string; foot: string; back?: string }) {
  const logo = brand.logo ? `data:image/png;base64,${brand.logo.toString("base64")}` : null;
  const inBrand = { "--client-color": brand.color } as React.CSSProperties;

  return (
    <main className="min-h-screen p-4 sm:p-8 bg-[var(--bg)]" data-shared-report="">
      <div className="w-full max-w-3xl mx-auto">
        <div className="h-1.5 rounded-full mb-5" style={{ background: brand.color }} />
        {back && <p className="text-sm mt-0 mb-3"><a href={back} className="underline" data-client-back="">← Back to your page</a></p>}
        <header className="flex flex-wrap items-center gap-4 mb-5">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URI, nothing to optimise */}
          {logo && <img src={logo} alt={`${brand.name} logo`} className="max-h-14 w-auto" data-share-logo="" />}
          <div className="flex-1 min-w-0">
            <h1 className="client-heading font-mono font-bold text-2xl leading-tight m-0" style={inBrand}>{content.name}</h1>
            <p className="text-xs text-[var(--mute)] m-0">{brand.name} · the last {content.weeks} weeks · prepared {content.generated}</p>
          </div>
          <a href={pdfHref} className="btn" data-share-pdf="">Download PDF</a>
        </header>
        <div className="flex flex-col gap-3">
          {content.sections.map((s, i) => (
            <section key={`${s.title}-${i}`} className="card">
              <h2 className="client-heading font-mono font-bold text-sm mb-2" style={inBrand}>{s.title}</h2>
              {s.lines.map((l, j) => (
                <p key={j} className="text-sm m-0 py-0.5" style={l.muted ? { color: "var(--mute)" } : undefined}>{l.text}</p>
              ))}
            </section>
          ))}
        </div>
        <p className="text-2xs text-[var(--mute)] mt-4">{content.dataNote}</p>
        <p className="text-2xs text-[var(--mute)] mt-1">{foot}</p>
      </div>
    </main>
  );
}
