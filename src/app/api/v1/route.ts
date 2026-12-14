import { NextRequest, NextResponse } from "next/server";
import { PRODUCT } from "@/lib/product";

// Minimal API surface so external programs can drive Publisher. AI apps use the MCP server at /api/mcp instead.
// Authentication: a workspace API token (Settings → API tokens) as `Authorization: Bearer mys_…`,
// OR the session cookie when called from a browser (lib/api-auth.ts, E-SEC-16).
//
// Discovery: GET /api/v1 returns the catalog of endpoints.

const CATALOG = {
  name: `${PRODUCT} API`,
  version: "1.0",
  authentication: "Authorization: Bearer <workspace API token from Settings → API tokens> (read or write scope), or the session cookie from a browser. A workspace on hold answers 423 and says why.",
  endpoints: [
    { method: "GET", path: "/api/v1/channels",     description: "List channels in the caller's workspace." },
    { method: "GET", path: "/api/v1/scripts",      description: "List scripts (optional ?channelId)." },
    { method: "GET", path: "/api/v1/ideas",        description: "List ideas (optional ?channelId)." },
    { method: "POST", path: "/api/v1/scripts",     description: "Create a draft script with title + channelId (write scope)." },
    { method: "GET", path: "/api/v1/social-posts",  description: "With a write token: the workspace's name and how many connected accounts a post from Producer Studio would go to." },
    { method: "POST", path: "/api/v1/social-posts", description: "From Producer Studio: {externalId, title, text, captions?, videoUrl}. Publisher fetches the video from Producer's address and makes a post that waits for approval (write scope)." },
    { method: "GET", path: "/api/v1/social-posts/results?ids=producer:<id>,…", description: "How videos sent from Producer Studio did (read scope, up to 100 ids): where each post stands and, per account, its newest numbers and those of its first week. An id with no post here is left out." },
    { method: "GET", path: "/api/scripts/[id]/export?format=docx|pdf", description: "Export script (auth required)." },
    { method: "GET", path: "/api/scripts/[id]/generate?stage=outline|script", description: "Server-Sent Events streaming generation." },
  ],
  mcp: {
    path: "/api/mcp",
    note: "For AI apps: an MCP server over HTTP. Sign in (OAuth) or send the same token. Read looks things up; write also adds ideas and drafts, which wait for a person.",
  },
};

export async function GET(_req: NextRequest) {
  return NextResponse.json(CATALOG, { headers: { "Cache-Control": "public, max-age=300" } });
}
