import { NextRequest, NextResponse } from "next/server";
import { requireMembership, canAdmin } from "@/lib/acl";
import { exchangeAnalyticsCode } from "@/lib/google/analytics-oauth";
import { consumeOauthState } from "@/lib/google/oauth-state";
import { getPublicUrl } from "@/lib/public-url";

// Google redirects here after the user consents to the Search Console + GA4
// read scopes. Same security shape as the YouTube callback: the flow only
// completes for a SIGNED-IN admin whose current workspace matches the `state`
// we sent — a stray or forged callback can't attach a token elsewhere.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const oauthError = url.searchParams.get("error");
  // ⚠ Redirect against the PUBLIC origin, never url.origin: behind Railway's
  // proxy req.url carries the container's internal host (localhost:8080), and
  // a redirect built on it strands the user on a dead page after consent.
  const publicOrigin = await getPublicUrl();
  const back = (msg: string, ok = false) =>
    NextResponse.redirect(new URL(`/admin/analytics?${ok ? "ok" : "err"}=${encodeURIComponent(msg)}`, publicOrigin));

  if (oauthError) return back(`Google returned "${oauthError}".`);
  if (!code || !state) return back("Missing authorization code.");

  let workspaceId: string;
  try {
    const { workspace, membership } = await requireMembership();
    if (!canAdmin(membership.role)) return back("Only an admin can connect Google Analytics.");
    workspaceId = workspace.id;
  } catch {
    return back("Sign in as an admin, then connect Google again.");
  }

  // The state must be the single-use nonce THIS workspace was issued when an
  // admin pressed Connect (a guessable workspace id used to be accepted).
  if (!(await consumeOauthState(workspaceId, "analytics", state))) {
    return back("This authorization link has expired or wasn't started from this workspace. Press Connect Google again.");
  }

  const result = await exchangeAnalyticsCode(workspaceId, code, publicOrigin);
  if (result.ok) {
    // What Google refused the account before says nothing about this one: ask again at once.
    const { sourceChanged, syncWorkspaceAnalytics } = await import("@/lib/analytics/sync");
    await sourceChanged(workspaceId, {}).catch(() => undefined);
    await syncWorkspaceAnalytics(workspaceId).catch(() => null);
    await import("@/lib/analytics/ga4-site").then((m) => m.refreshGa4SiteCheck(workspaceId, true)).catch(() => null);
  }
  return back(result.message, result.ok);
}
