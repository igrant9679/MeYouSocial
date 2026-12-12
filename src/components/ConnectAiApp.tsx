import { CopyButton } from "@/components/CopyButton";
import { KEPT_BACK, LOOK_UPS, MAKES } from "@/lib/mcp/offer";
import { claudeCodeSignIn, configFor, TOKEN_PLACE } from "@/lib/mcp/connect";

/**
 * Settings → API tokens: how to connect ChatGPT, Claude or another AI app to this workspace, and what it may do here.
 * Signing in comes first (2026-12-12): every app here can, and there is no secret to copy. The two lists are the
 * server's own (lib/mcp/offer.ts), so the page can't promise something it doesn't offer.
 */
export function ConnectAiApp({ address, workspace }: { address: string; workspace: string }) {
  const code = "block select-all break-all whitespace-pre-wrap text-2xs rounded-lg border border-[var(--line)] p-2 flex-1 min-w-0";
  const way = "rounded-lg border border-[var(--line)] px-3 py-2";
  const summary = "cursor-pointer font-semibold text-sm";
  const steps = "list-decimal pl-5 mt-2 mb-0 flex flex-col gap-1";
  const allow = <>Publisher opens and asks you. Pick <b>{workspace}</b> and what it may do, then press <b>Allow</b>.</>;
  return (
    <section className="card mb-4 flex flex-col gap-3" data-connect-ai-app>
      <div>
        <h2 className="font-mono text-base font-bold m-0">Connect an AI app</h2>
        <p className="text-xs text-[var(--mute)] m-0 mt-0.5">
          ChatGPT, Claude, Claude Code and other AI apps can work in {workspace}. Give the app this address and sign in when it asks. <b>Read only</b> looks things up; <b>read and write</b> also adds ideas and drafts.
        </p>
      </div>
      <div className="flex items-center gap-2" data-mcp-address>
        <code className={code}>{address}</code>
        <CopyButton text={address} />
      </div>

      <div className="flex flex-col gap-2 text-xs">
        <details className={way} data-way="chatgpt">
          <summary className={summary}>ChatGPT</summary>
          <ol className={steps}>
            <li>On the web, open <b>chatgpt.com/plugins</b>, press the plus, then <b>Add custom MCP server</b>.</li>
            <li>Name it Publisher. Under <b>Connection</b>, paste the address above as the <b>Server URL</b>.</li>
            <li>For how people sign in, choose <b>OAuth</b>. Leave any box for a client ID or secret empty.</li>
            <li>Read ChatGPT&apos;s warning, agree to it, and press <b>Create as a plugin</b>. Install it from your plugins.</li>
            <li>{allow}</li>
            <li>In a chat, type <b>@</b> and pick Publisher.</li>
          </ol>
          <p className="m-0 mt-2 text-[var(--mute)]">In a company&apos;s ChatGPT workspace, its admin may have to allow this first.</p>
        </details>
        <details className={way} data-way="claude">
          <summary className={summary}>Claude on the web or in its app</summary>
          <ol className={steps}>
            <li>In Claude, open <b>Customize → Connectors</b>, then <b>Add → Add custom connector</b>. On a Team or Enterprise plan an owner does this under Organization settings → Connectors, and each person then connects.</li>
            <li>Paste the address above, press <b>Continue</b>, and name it Publisher.</li>
            <li>Under <b>Sign-in method</b>, keep <b>OAuth</b>, and Claude&apos;s own client if it asks which. Press <b>Add</b>, then <b>Connect</b>.</li>
            <li>{allow}</li>
          </ol>
          <p className="m-0 mt-2 text-[var(--mute)]">Claude asks you before it changes anything, unless you tell it not to.</p>
        </details>
        <details className={way} data-way="claude-code">
          <summary className={summary}>Claude Code</summary>
          <p className="m-0 mt-2">Run these two, one after the other. The second opens Publisher in your browser, which asks you.</p>
          {claudeCodeSignIn(address).map((line) => <div key={line} className="flex items-start gap-2 mt-2"><code className={code}>{line}</code><CopyButton text={line} /></div>)}
        </details>
        <details className={way} data-way="other">
          <summary className={summary}>Another app, or one that takes a token</summary>
          <p className="m-0 mt-2">Any app that connects to a remote MCP server works. Give it the address above: most then open Publisher and ask you, as ChatGPT does. One that can&apos;t sign in, or runs where nobody is, takes a token instead: make one below and send it as the header <code>Authorization: Bearer</code>, a space, then the token. Apps set up with a file read something like this, with your token in place of <code>{TOKEN_PLACE}</code>:</p>
          <div className="flex items-start gap-2 mt-2"><code className={code}>{configFor(address)}</code><CopyButton text={configFor(address)} /></div>
        </details>
        <details className={way} data-mcp-tools>
          <summary className={summary}>What it can do, and what stays with a person</summary>
          <div className="grid gap-4 mt-2 sm:grid-cols-2">
            <div>
              <h3 className="font-mono text-xs font-bold m-0 mb-1">Look up, with read only ({Object.keys(LOOK_UPS).length})</h3>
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
