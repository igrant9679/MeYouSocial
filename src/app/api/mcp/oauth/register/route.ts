import { registerApp } from "@/lib/mcp/clients";
import { appRoute } from "@/lib/mcp/oauth-route";
import { SignInError, sweepSignIns } from "@/lib/mcp/signin";

/**
 * An AI app that isn't a public document gets an id here (RFC 7591). ⚠ Open to anyone, as the standard has it: an id
 * opens nothing. All it holds is where a person may be sent back to, and one nobody says yes to is gone in a day.
 */
export const POST = appRoute("appRegisterPerIp", async (body) => {
  let doc: unknown;
  try {
    doc = JSON.parse(body);
  } catch {
    throw new SignInError("invalid_request", "Send JSON");
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new SignInError("invalid_request", "Send a JSON object");
  await sweepSignIns();
  const app = await registerApp(doc);
  return {
    status: 201,
    body: {
      client_id: app.id,
      client_id_issued_at: Math.floor(app.createdAt.getTime() / 1000),
      client_name: app.name,
      redirect_uris: app.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
  };
});
