import { agentCaller, agentToken } from "@/lib/api-auth";
import { mcpServerFor } from "@/lib/mcp/server";
import { signInChallenge } from "@/lib/mcp/metadata";
import { answer, E, rpcError } from "@/lib/mcp/protocol";
import { getPublicUrl } from "@/lib/public-url";

/**
 * /api/mcp — the address an AI app (ChatGPT, Claude, Claude Code …) connects to (2026-12-12, the owner's "Yes, build it").
 * It speaks MCP (lib/mcp/protocol.ts) and takes a workspace API token, or the token of an app an admin signed in
 * (lib/mcp/signin.ts); never the session cookie (`agentCaller`). What it offers, and what it deliberately doesn't, is
 * lib/mcp/offer.ts.
 */

// A call answers within 40 s (lib/mcp/patience.ts); what it started goes on in this process.
export const maxDuration = 60;

const MAX_BODY = 256 * 1024;
/** Web pages that may call. An app's own servers, and programs, send no Origin at all. */
const ORIGINS = new Set(["https://claude.ai", "https://claude.com", "https://chatgpt.com"]);

function refuse(status: number, message: string, headers: Record<string, string> = {}): Response {
  return Response.json(rpcError(null, E.request, message), { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export async function POST(req: Request) {
  const base = await getPublicUrl();
  const origin = req.headers.get("origin");
  if (origin !== null && origin !== base && !ORIGINS.has(origin)) return refuse(403, "This page may not call Publisher.");
  const who = await agentCaller(req.headers);
  if ("error" in who) {
    // A 401 says where the sign-in is: that is how an app knows to ask the person (lib/mcp/metadata.ts).
    return refuse(who.status, who.error, who.status === 429 ? { "Retry-After": String(who.retryAfter ?? 30) } : who.status === 401 ? { "WWW-Authenticate": signInChallenge(base, agentToken(req.headers) !== null) } : {});
  }
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return refuse(413, "That message is too long: 256 KB is the most.");
  const raw = await req.text();
  if (raw.length > MAX_BODY) return refuse(413, "That message is too long: 256 KB is the most.");
  const r = await answer(raw, (name) => req.headers.get(name), mcpServerFor(who.caller, base));
  return r.body ? Response.json(r.body, { status: r.status, headers: { "Cache-Control": "no-store" } }) : new Response(null, { status: r.status });
}

// No streams and no sessions: nothing to GET, nothing to DELETE.
const postOnly = () => refuse(405, "Send MCP messages with POST.", { Allow: "POST" });
export { postOnly as GET, postOnly as DELETE };
