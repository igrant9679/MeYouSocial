import { metadataAnswer, serverMetadata } from "@/lib/mcp/metadata";
import { getPublicUrl } from "@/lib/public-url";

/** How an AI app signs someone in here (RFC 8414): the page that asks, and where it trades what it gets. */
export const GET = async () => metadataAnswer(serverMetadata(await getPublicUrl()));
