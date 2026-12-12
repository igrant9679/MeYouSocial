-- Signing in an AI app (2026-12-12, the owner's "Yes, build it"): ChatGPT's own app asks a person to sign in instead of
-- taking a token (src/lib/mcp/signin.ts). What a person said yes to is an ApiToken row without a token of its own
-- (tokenHash null, clientId set), so its rights, the list in Settings, Revoke and the audit trail are the same ones.
-- Only hashes of codes and tokens are stored.
ALTER TABLE "ApiToken" ALTER COLUMN "tokenHash" DROP NOT NULL;
ALTER TABLE "ApiToken" ADD COLUMN "clientId" TEXT;
ALTER TABLE "ApiToken" ADD COLUMN "clientHost" TEXT;

CREATE TABLE "McpClient" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "redirectUris" TEXT[],
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "McpClient_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "McpSignInCode" (
    "hash" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "clientHost" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "apiTokenId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "McpSignInCode_pkey" PRIMARY KEY ("hash")
);
CREATE INDEX "McpSignInCode_workspaceId_idx" ON "McpSignInCode"("workspaceId");
CREATE INDEX "McpSignInCode_expiresAt_idx" ON "McpSignInCode"("expiresAt");
ALTER TABLE "McpSignInCode" ADD CONSTRAINT "McpSignInCode_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "McpSignInToken" (
    "hash" TEXT NOT NULL,
    "apiTokenId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "McpSignInToken_pkey" PRIMARY KEY ("hash")
);
CREATE INDEX "McpSignInToken_apiTokenId_idx" ON "McpSignInToken"("apiTokenId");
ALTER TABLE "McpSignInToken" ADD CONSTRAINT "McpSignInToken_apiTokenId_fkey" FOREIGN KEY ("apiTokenId") REFERENCES "ApiToken"("id") ON DELETE CASCADE ON UPDATE CASCADE;
