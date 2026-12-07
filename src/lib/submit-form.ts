import { db } from "@/lib/db";

/**
 * The public topic form's channel (E-SET-08), by its custom slug or its id —
 * slug first. A channel in a deleted workspace has no form (security part 8).
 */
export async function channelForSubmit(slugOrId: string) {
  const select = { id: true, workspaceId: true, name: true, accentColor: true, nicheDescription: true, submissionsOpen: true, submitSlug: true } as const;
  const key = slugOrId.slice(0, 64);
  return (await db.channel.findFirst({ where: { submitSlug: key.toLowerCase(), workspace: { deletedAt: null } }, select }))
    ?? (await db.channel.findFirst({ where: { id: key, workspace: { deletedAt: null } }, select }));
}

// The slug's rules and the form's path are pure (the channel page checks a slug as it is typed): lib/submit-slug.ts.
export { slugProblem, submitPath } from "@/lib/submit-slug";
