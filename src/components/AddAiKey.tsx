import { ExternalLink, KeyRound } from "lucide-react";
import { saveApiKeyAction } from "@/app/actions/api-keys";
import { SubmitButton } from "@/components/SubmitButton";
import { KEY_GUIDES } from "@/lib/add-key";

/**
 * The one box for a workspace that needs an AI key of its own and has none (lib/add-key.ts): where to get one, step by step,
 * and one field that tells whose key was pasted. It stands first on Settings → Keys, and goes once a key is saved.
 */
export function AddAiKey({ paid }: { paid: boolean }) {
  return (
    <section id="key-auto" className="card mb-4 scroll-mt-20 flex flex-col gap-3" style={paid ? { borderColor: "var(--amber)" } : undefined} data-add-ai-key>
      <div>
        <h2 className="font-mono text-base font-bold m-0 flex items-center gap-1.5">
          <KeyRound className="w-4 h-4" style={{ color: "var(--accent-on)" }} aria-hidden /> {paid ? "Add an AI key to start writing again" : "Add your own AI key"}
        </h2>
        <p className="m-0 mt-1 text-sm">
          {paid
            ? "Your membership is paid, so Publisher writes on your own key. Until you add one, nothing new is written."
            : "During the free trial Publisher writes on our AI. From your first payment it needs your own key, so add one before then. Once it is here, Publisher uses it right away."}{" "}
          A key is a long password an AI company gives you, and that company bills you for what you use. One is enough to start.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        {KEY_GUIDES.map((g, i) => (
          <details key={g.id} name="ai-key-guide" open={i === 0} className="border border-[var(--line)] rounded-lg p-3" data-key-guide={g.id}>
            <summary className="cursor-pointer text-sm"><b>{g.title}</b><span className="text-[var(--mute)]"> · {g.gives}</span></summary>
            <ol className="m-0 mt-2 pl-5 text-sm list-decimal space-y-1">
              <li>
                Open{" "}
                <a href={g.page.href} target="_blank" rel="noopener noreferrer" className="underline inline-flex items-center gap-1" style={{ color: "var(--accent-on)" }}>
                  {g.page.label} <ExternalLink className="w-3 h-3" aria-hidden />
                </a>
              </li>
              {g.steps.map((s) => <li key={s}>{s}</li>)}
              <li>Paste it below.</li>
            </ol>
            <p className="m-0 mt-2 text-xs text-[var(--mute)]">{g.note}</p>
          </details>
        ))}
      </div>
      <form action={saveApiKeyAction} className="flex flex-col gap-1.5">
        <input type="hidden" name="provider" value="auto" />
        <label htmlFor="ai-key-value" className="text-sm font-semibold">Your key</label>
        <div className="flex flex-wrap gap-2">
          <input id="ai-key-value" name="value" type="password" autoComplete="off" required placeholder="Paste the key from any of the three" className="flex-1 min-w-40 border border-[var(--line-2)] rounded-lg p-2 text-sm font-mono" />
          <SubmitButton className="btn primary" pendingText="Trying the key…">Save and try it</SubmitButton>
        </div>
        <p className="m-0 text-xs text-[var(--mute)]">Publisher asks the AI for one word to see that the key works, and tells you what came back. The key is stored encrypted.</p>
      </form>
    </section>
  );
}
