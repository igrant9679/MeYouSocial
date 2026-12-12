import { PRODUCT } from "@/lib/product";
import { MCP_PATH } from "@/lib/mcp/connect";

/**
 * What an AI app reads to find out how to sign someone in (2026-12-12): /api/mcp's 401 names the first document, the
 * first names the second, and the second names our addresses. Every address is on the host the app called, because apps
 * compare them letter for letter. Pure.
 */

export const CONNECT_PATH = "/connect";
export const RESOURCE_PATH = "/.well-known/oauth-protected-resource";
/** Read once by each app that connects; a stale copy would name an address that moved. */
const HEADERS = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };

/** About the MCP server (RFC 9728). */
export const resourceMetadata = (base: string) => ({
  resource: `${base}${MCP_PATH}`,
  resource_name: PRODUCT,
  authorization_servers: [base],
  scopes_supported: ["read", "write"],
  bearer_methods_supported: ["header"],
});

/** About the sign-in (RFC 8414). Public apps only: PKCE instead of a secret. */
export const serverMetadata = (base: string) => ({
  issuer: base,
  authorization_endpoint: `${base}${CONNECT_PATH}`,
  token_endpoint: `${base}${MCP_PATH}/oauth/token`,
  registration_endpoint: `${base}${MCP_PATH}/oauth/register`,
  revocation_endpoint: `${base}${MCP_PATH}/oauth/revoke`,
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  revocation_endpoint_auth_methods_supported: ["none"],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
  scopes_supported: ["read", "write", "offline_access"],
});

export const metadataAnswer = (body: object): Response => Response.json(body, { headers: HEADERS });

/** What a 401 from /api/mcp carries. `tried` is a token that doesn't work, rather than none. */
export const signInChallenge = (base: string, tried: boolean): string =>
  `Bearer realm="${PRODUCT}"${tried ? ', error="invalid_token"' : ""}, resource_metadata="${base}${RESOURCE_PATH}${MCP_PATH}", scope="read write"`;
