import { getWorkspaceSettingRaw } from "@/lib/settings";
import type { ZernioStage } from "@/lib/zernio/version";

/** The words of the four switches (Settings → Connections), in the order they are meant to be turned on. */
export const STAGE_COPY: Record<ZernioStage, { name: string; what: string }> = {
  reads: { name: "Reading", what: "Accounts, boards, sent posts and their results, and follower counts. Nothing is changed in Zernio." },
  engage: { name: "Engage and connecting", what: "Messages, comments, reviews and the replies to them, and signing an account in." },
  notices: { name: "Notices from Zernio", what: "A post went out or failed, someone wrote, an account came or went. Needs the version 2 webhook below." },
  sending: { name: "Sending posts", what: "Pictures and videos, and the posts themselves." },
};

/** Whose webhook tells this workspace's news: its own when it brought its own Zernio key, else the platform's (null). */
export async function noticeSender(workspaceId: string): Promise<string | null> {
  return (await getWorkspaceSettingRaw(workspaceId, "zernio:api_key")) ? workspaceId : null;
}
