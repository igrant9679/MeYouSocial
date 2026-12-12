import { appRoute } from "@/lib/mcp/oauth-route";
import { signOutApp } from "@/lib/mcp/signin";

/** An AI app signs itself out (RFC 7009). The answer is the same whether or not there was anything to end. */
export const POST = appRoute("appSignInPerIp", async (body) => {
  await signOutApp(new URLSearchParams(body));
  return { body: {} };
});
