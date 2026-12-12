import { MCP_PATH } from "@/lib/mcp/connect";
import { appRoute } from "@/lib/mcp/oauth-route";
import { redeemCode, renew, SignInError } from "@/lib/mcp/signin";
import { getPublicUrl } from "@/lib/public-url";

/** An AI app trades the code it got from /connect for tokens, and later renews them (lib/mcp/signin.ts). */
export const POST = appRoute("appSignInPerIp", async (body) => {
  const f = new URLSearchParams(body);
  const resource = `${await getPublicUrl()}${MCP_PATH}`;
  switch (f.get("grant_type")) {
    case "authorization_code": return { body: await redeemCode(f, resource) };
    case "refresh_token": return { body: await renew(f, resource) };
    default: throw new SignInError("unsupported_grant_type", "grant_type is authorization_code or refresh_token, sent as a form");
  }
});
