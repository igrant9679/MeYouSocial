import { getInboxLists } from "@/lib/inbox";
import { behindLists, buildQueue, waitingOnYou } from "@/lib/inbox-queue";
import { arrange, SPACE_ROWS, type Everywhere, type Shut, type Space } from "@/lib/inbox-everywhere";
import { canAdmin, canEdit } from "@/lib/acl";
import { askedFor } from "@/lib/ask-expert-data";
import type { Asked } from "@/lib/ask-expert";
import { shutDoor } from "@/lib/workspace-doors";
import { getPostingTimeZone } from "@/lib/social/slots";
import type { Role } from "@prisma/client";

/** Workspaces read at a time: each one reads its held articles' checks. */
const AT_ONCE = 3;

export type ReadSpace = Space & { timeZone: string; asked: Map<string, Asked> };
export type Person = {
  id: string; email: string; totpEnabledAt: Date | null;
  memberships: ReadonlyArray<{ workspaceId: string; role: Role; status: string; workspace: { name: string } }>;
};

/**
 * Every workspace this person is an active member of, as its own Inbox would
 * show it to them. ⚠ What a workspace's own pages would refuse them is not read
 * here either (`shutDoor`).
 */
export async function inboxEverywhere(user: Person): Promise<Everywhere<ReadSpace>> {
  const mine = user.memberships.filter((m) => m.status === "active");
  const spaces: ReadSpace[] = [];
  for (let i = 0; i < mine.length; i += AT_ONCE) spaces.push(...(await Promise.all(mine.slice(i, i + AT_ONCE).map((m) => readSpace(user, m)))));
  return arrange(spaces);
}

async function readSpace(user: Person, m: Person["memberships"][number]): Promise<ReadSpace> {
  const base = { id: m.workspaceId, name: m.workspace.name, timeZone: "UTC", asked: new Map<string, Asked>() };
  const shut = (why: Shut): ReadSpace => ({ ...base, items: [], waiting: 0, shut: why });
  try {
    const door = await shutDoor(user, m);
    if (door) return shut(door);
    const who = { admin: canAdmin(m.role), editor: canEdit(m.role) };
    const [lists, timeZone] = await Promise.all([getInboxLists(m.workspaceId, { ...who, userId: user.id }), getPostingTimeZone(m.workspaceId).catch(() => "UTC")]);
    const items = buildQueue(lists, who).filter((i) => i.lane === "you");
    const articles = items.slice(0, SPACE_ROWS).filter((i) => i.key.startsWith("article:")).map((i) => i.key.slice(8));
    const asked = await askedFor(m.workspaceId, articles).catch(() => base.asked);
    return { ...base, items, waiting: waitingOnYou(buildQueue(lists, who), behindLists(lists), who), shut: null, timeZone, asked };
  } catch (e) {
    console.error(`[inbox] ${m.workspaceId} couldn't be read for the list of all workspaces:`, e instanceof Error ? e.message : e);
    return shut("unread");
  }
}
