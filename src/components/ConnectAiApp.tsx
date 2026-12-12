import { CopyButton } from "@/components/CopyButton";
import { KEPT_BACK, LOOK_UPS, MAKES } from "@/lib/mcp/offer";
import { claudeCodeCommand, configFor, TOKEN_PLACE } from "@/lib/mcp/connect";

/**
 * Settings → API tokens: how to connect Claude or another AI app to this workspace, and what it may do here. The two
 * lists are the server's own (lib/mcp/offer.ts), so the page can't promise something it doesn't offer.
 */
export function ConnectAiApp({ address, workspace }: { address: string; workspace: string }) {
  const code = "block select-all break-all whitespace-pre-wrap text-2xs rounded-lg border border-[var(--line)] p-2 flex-1 min-w-0";
  const way = "rounded-lg border border-[var(--line)] px-3 py-2";
  const summary = "cursor-pointer font-semibold text-sm";
  return (
    <section className="card mb-4 flex flex-col gap-3" data-connect-ai-app>
      <div>
        <h2 className="font-mono text-base font-bold m-0">Connect an AI app</h2>
        <p className="text-xs text-[var(--mute)] m-0 mt-0.5">
          Claude, Claude Code and other AI apps can work in {workspace} through this address, with a token made above. A <b>read</b> token looks things up; a <b>read and write</b> one also adds ideas and drafts.
        </p>
      </div>
      <div className="flex items-center gap-2" data-mcp-address>
        <code className={code}>{address}</code>
        <CopyButton text={address} />
      </div>

      <div className="flex flex-col gap-2 text-xs">
        <details className={way}>
          <summary className={summary}>Claude on the web or in its app</summary>
          <ol className="list-decimal pl-5 mt-2 mb-0 flex flex-col gap-1">
            <li>Make a token above and copy it.</li>
            <li>In Claude, open <b>Connectors</b>, then <b>Add</b> → <b>Add custom connector</b>. On a Team or Enterprise plan an owner does this under Organization settings → Connectors.</li>
            <li>Paste the address above and name it Publisher.</li>
            <li>For how people sign in, choose <b>API key</b> and paste the token. If that choice isn&apos;t there, choose <b>No sign-in</b> and, under <b>Request headers</b>, add <code>authorization</code> with the value <code>Bearer</code>, a space, then the token.</li>
            <li>Press <b>Add</b>. Claude asks you before it changes anything, unless you tell it not to.</li>
          </ol>
        </details>
        <details className={way}>
          <summary className={summary}>Claude Code</summary>
          <p className="m-0 mt-2">Run this with your token in place of <code>{TOKEN_PLACE}</code>. Right after you make a token, the box above has the line with the token already in it.</p>
          <div className="flex items-start gap-2 mt-2"><code className={code}>{claudeCodeCommand(address)}</code><CopyButton text={claudeCodeCommand(address)} /></div>
        </details>
        <details className={way}>
          <summary className={summary}>Another app</summary>
          <p className="m-0 mt-2">Any app that takes a remote MCP server and a token works: the address above, and the header <code>Authorization: Bearer</code> with the token. Apps set up with a file read something like this:</p>
          <div className="flex items-start gap-2 mt-2"><code className={code}>{configFor(address)}</code><CopyButton text={configFor(address)} /></div>
          <p className="m-0 mt-2"><b>ChatGPT&apos;s own app can&apos;t connect yet.</b> It asks people to sign in instead of taking a token, and Publisher doesn&apos;t offer that sign-in.</p>
        </details>
        <details className={way} data-mcp-tools>
          <summary className={summary}>What it can do, and what stays with a person</summary>
          <div className="grid gap-4 mt-2 sm:grid-cols-2">
            <div>
              <h3 className="font-mono text-xs font-bold m-0 mb-1">Look up, with any token ({Object.keys(LOOK_UPS).length})</h3>
              <p className="m-0">{Object.values(LOOK_UPS).map((o) => o.title).join(" · ")}</p>
            </div>
            <div>
              <h3 className="font-mono text-xs font-bold m-0 mb-1">Add and draft, with read and write ({Object.keys(MAKES).length})</h3>
              <p className="m-0">{Object.values(MAKES).map((o) => o.title).join(" · ")}</p>
            </div>
          </div>
          <p className="m-0 mt-3"><b>What it makes waits for you.</b> Ideas land on the board, posts on Approvals, articles at review, and images wait to be approved.</p>
          <p className="m-0 mt-1" data-kept={Object.keys(KEPT_BACK).length}><b>It can&apos;t</b> approve or reject, publish, schedule or send, change a setting, or invite or change people. Those are done here, by a person.</p>
        </details>
      </div>
    </section>
  );
}
