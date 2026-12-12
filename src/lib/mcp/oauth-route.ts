import { hit, ipFrom, type LimitName } from "@/lib/rate-limit";
import { AppRefused } from "@/lib/mcp/clients";
import { SignInError } from "@/lib/mcp/signin";

/**
 * The app's side of signing in (2026-12-12): /api/mcp/oauth/{register,token,revoke}. No session here, and no cookie is
 * read: these calls come from the app's own servers, or a program on someone's computer. Errors are in the standard's
 * words (RFC 6749 §5.2), so an app knows whether to ask the person again.
 */

const BODY_MAX = 32 * 1024;
const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };

const refuse = (status: number, error: string, description: string, headers: Record<string, string> = {}) =>
  Response.json({ error, error_description: description }, { status, headers: { ...NO_STORE, ...headers } });

/** A POST handler that counts the caller, reads a small body and answers in JSON. */
export function appRoute(limit: LimitName, run: (body: string) => Promise<{ status?: number; body: object }>) {
  return async (req: Request): Promise<Response> => {
    try {
      const counted = await hit(limit, ipFrom(req.headers));
      if (!counted.ok) return refuse(429, "temporarily_unavailable", "Too many sign-ins from this address. Wait a moment, then try again.", { "Retry-After": String(counted.retryAfter) });
      if (Number(req.headers.get("content-length") ?? 0) > BODY_MAX) return refuse(413, "invalid_request", "That is too long.");
      const body = await req.text();
      if (body.length > BODY_MAX) return refuse(413, "invalid_request", "That is too long.");
      const r = await run(body);
      return Response.json(r.body, { status: r.status ?? 200, headers: NO_STORE });
    } catch (e) {
      if (e instanceof SignInError) return refuse(400, e.code, e.message);
      if (e instanceof AppRefused) return refuse(400, "invalid_redirect_uri", e.message);
      console.error("[mcp sign-in] failed:", e instanceof Error ? e.message : e);
      return refuse(500, "server_error", "Something went wrong in Publisher. Try again.");
    }
  };
}
