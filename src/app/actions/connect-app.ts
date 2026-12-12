"use server";

import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import { requireRole } from "@/lib/acl";
import { getPublicUrl } from "@/lib/public-url";
import { MCP_PATH } from "@/lib/mcp/connect";
import { AppRefused } from "@/lib/mcp/clients";
import { CONNECT_PATH } from "@/lib/mcp/metadata";
import { backTo, readAsk, roomFor, sayYes } from "@/lib/mcp/signin";

/**
 * /connect's Allow (2026-12-12): an admin lets an AI app into one workspace. ⚠ What the app wants is read again here from
 * its own request, never from what the page says it was; and who may say yes is `requireRole`'s to decide, for the
 * workspace picked — so a hold, the two-factor rule and the operator's read-only support view hold here as everywhere.
 */
export async function allowAppAction(formData: FormData) {
  const query = String(formData.get("q") ?? "").slice(0, 8000);
  // ⚠ A code, never a sentence: the address is anyone's to write, and this page asks for a decision.
  const again = (why: "pick" | "full") => redirect(`${CONNECT_PATH}?${query}&stopped=${why}`);
  const picked = String(formData.get("workspaceId") ?? "");
  // Empty would mean "the active one" to requireRole, which is nobody's answer to this question.
  if (!picked) again("pick");
  const { user, workspace } = await requireRole("ADMIN", picked);
  const site = await getPublicUrl();
  let to: string;
  try {
    const { ask, problem } = await readAsk(new URLSearchParams(query), `${site}${MCP_PATH}`);
    if (problem) to = backTo(ask.redirectUri, site, { error: problem.code, error_description: problem.message, state: ask.state });
    else {
      if (!(await roomFor(workspace.id))) return again("full");
      const code = await sayYes(ask, { userId: user.id, workspaceId: workspace.id, access: formData.get("access") === "write" ? "write" : "read" });
      to = backTo(ask.redirectUri, site, { code, state: ask.state });
    }
  } catch (e) {
    // The app can't be checked any more: the page says so itself.
    if (e instanceof AppRefused) redirect(`${CONNECT_PATH}?${query}`);
    throw e;
  }
  redirect(to);
}

/** "Not you?": sign out, then back to the same question. */
export async function connectAsSomeoneElseAction(formData: FormData) {
  await signOut({ redirectTo: `/signin?next=${encodeURIComponent(`${CONNECT_PATH}?${String(formData.get("q") ?? "").slice(0, 8000)}`)}` });
}
