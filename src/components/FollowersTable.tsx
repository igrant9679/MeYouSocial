import { CsvButton } from "@/components/CsvButton";
import { networkFor } from "@/lib/social/networks";
import { accountNote, growthChip, type AccountFollowers, type GrowthTone } from "@/lib/social/follower-growth";

/**
 * Each account's followers and how they changed (2026-12-28), on Social performance and in a report's Followers section.
 * Server only. A dash is an account with no count, with why under its name.
 */

const TONE: Record<GrowthTone, string> = { up: "var(--green-on)", down: "var(--rose-on)", flat: "var(--mute)" };
const cell = "py-1.5 px-2 border-b border-[var(--line)] align-top";

export function FollowersTable({ rows, end, csv }: { rows: AccountFollowers[]; end: Date; csv: string }) {
  return (
    <div className="overflow-x-auto">
      <div className="flex justify-end mb-1"><CsvButton table={csv} filename={csv} /></div>
      <table data-csv={csv} className="w-full text-xs border-collapse" data-followers={rows.length}>
        <thead>
          <tr className="text-left text-[var(--mute)]">
            {["Account", "Followers", "Change"].map((h, i) => (
              <th key={h} className={`py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] ${i ? "text-right" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const net = networkFor(r.provider);
            const chip = growthChip(r);
            const note = accountNote(r, end);
            return (
              <tr key={r.id} data-follower-row={r.provider}>
                <td className={cell}>
                  <span className="font-semibold">{net?.label ?? r.provider}</span>
                  {r.name !== net?.label && <span className="text-[var(--mute)]"> · {r.name}</span>}
                  {note && <span className="block text-2xs text-[var(--mute)]">{note}</span>}
                </td>
                <td className={`${cell} text-right font-mono tabular-nums font-bold`}>{r.value === null ? "—" : r.value.toLocaleString("en-GB")}</td>
                <td className={`${cell} text-right font-mono tabular-nums whitespace-nowrap`} style={{ color: TONE[chip.tone] }}>{r.value === null ? "—" : chip.text}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
