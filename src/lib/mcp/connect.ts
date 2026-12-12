/** What a person copies to connect an AI app to /api/mcp (Settings → API tokens). Plain text: the browser reads it too. */

export const MCP_PATH = "/api/mcp";
/** Stands where the token goes until one is made. */
export const TOKEN_PLACE = "mys_YOUR_TOKEN";

/** Claude Code, signing in: add the address, then sign in. `publisher` is the name the person sees there. */
export const claudeCodeSignIn = (address: string): string[] => [`claude mcp add --transport http publisher ${address}`, "claude mcp login publisher"];

/** Claude Code with a token instead. */
export function claudeCodeCommand(address: string, token: string = TOKEN_PLACE): string {
  return `claude mcp add --transport http publisher ${address} --header "Authorization: Bearer ${token}"`;
}

/** The settings file most other apps read. */
export function configFor(address: string, token: string = TOKEN_PLACE): string {
  return JSON.stringify({ mcpServers: { publisher: { type: "http", url: address, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
}
