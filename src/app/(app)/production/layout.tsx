import { KanbanSquare } from "lucide-react";
import { requireMembership } from "@/lib/acl";
import { ProductionSubNav } from "@/components/ProductionSubNav";

export default async function ProductionLayout({ children }: { children: React.ReactNode }) {
  await requireMembership();
  return (
    <div>
      {/* Compact header: the blurb rides the h1's line and wraps under it on a narrow screen,
          so the tab strip and the board sit higher. */}
      <div className="flex items-center gap-3 mb-3">
        <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0" style={{ background: "var(--teal-soft)", color: "var(--teal-on)" }}>
          <KanbanSquare className="w-5 h-5" strokeWidth={2.25} />
        </span>
        <div className="flex-1 min-w-0 flex items-baseline gap-x-3 flex-wrap">
          <h1 className="font-mono font-bold text-xl leading-tight">Production</h1>
          <p className="text-xs text-[var(--mute)]">Run the channel. Writer&apos;s Room → Film Queue → Edit Bay → Calendar.</p>
        </div>
      </div>

      {/* The tab strip (with active state) lives in a client component — it
          needs usePathname, and lucide icons can't cross the props boundary. */}
      <ProductionSubNav />

      {children}
    </div>
  );
}
