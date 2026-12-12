import { metadataAnswer, resourceMetadata } from "@/lib/mcp/metadata";
import { getPublicUrl } from "@/lib/public-url";

/** Where an AI app finds out who signs people in to /api/mcp (RFC 9728). Public: there is nothing in it but addresses. */
export const GET = async () => metadataAnswer(resourceMetadata(await getPublicUrl()));
