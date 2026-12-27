import { NextResponse } from "next/server";
import { CATALOG } from "@/lib/api-catalog";

// GET /api/v1 — what other programs can call here (lib/api-catalog.ts). It says nothing about any workspace, so it
// needs no token. AI apps use the MCP server at /api/mcp instead. Who may call the rest: lib/api-auth.ts (E-SEC-16).

export async function GET() {
  return NextResponse.json(CATALOG, { headers: { "Cache-Control": "public, max-age=300" } });
}
