"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { cleanAnswer } from "@/lib/ask-expert";
import { keptFrom, readSaid, sentences, STORIES_AT, STORY_DAYS, STORY_KIND, STORY_MAX, tellsWho, tick, type Said } from "@/lib/customer-stories";
import { makeStoryPicture, oneLine, takeStory, usedCount, usedIn } from "@/lib/customer-stories-run";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { makeApprovalLink } from "@/lib/share-links";

/** Brand → Customer stories (lib/customer-stories.ts). ADMIN: the link opens without an account, and an admin's yes lets every writer quote it. Nothing is sent to anyone. */

function back(ok: boolean, msg: string, at = ""): never {
  for (const p of [STORIES_AT, "/brand", "/inbox"]) revalidatePath(p);
  redirect(`${STORIES_AT}?${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg)}${at}`);
}
const here = (id: string) => `&open=${encodeURIComponent(id)}#${encodeURIComponent(id)}`;
const tellNames = (hits: string[]) => hits.map((h) => `“${h}”`).join(" and ");

async function room(workspaceId: string): Promise<boolean> {
  return (await db.shareLink.count({ where: { workspaceId, revokedAt: null, expiresAt: { gt: new Date() } } })) < 50;
}
const FULL = "A workspace can have 50 open links, and it has them. Turn some off first.";

/** A link for one customer, to be copied and sent by the admin. */
export async function askCustomerAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const name = oneLine(formData.get("name"), STORY_MAX.name);
  const days = Number(formData.get("days"));
  if (!name) back(false, "Write the customer's name: their story comes back under it.", "&add=ask");
  if (!(STORY_DAYS as readonly number[]).includes(days)) back(false, "Choose how long the link stays open.", "&add=ask");
  if (!(await room(workspace.id))) back(false, FULL);
  const story = await db.customerStory.create({ data: { workspaceId: workspace.id, name, company: oneLine(formData.get("company"), STORY_MAX.company) || null, about: oneLine(formData.get("about"), STORY_MAX.about) || null, createdById: user.id }, select: { id: true } });
  const link = await makeApprovalLink({ workspaceId: workspace.id, kind: STORY_KIND, targetKey: story.id, label: name, days, userId: user.id });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "brand.story_asked", entityType: "customer_story", entityId: story.id, meta: { days, linkId: link.id } });
  back(true, `Link made for ${name}. Nothing was sent: copy the message and send it yourself.`, here(story.id));
}

/** A new link for somebody who was asked: the old one ran out, or went to the wrong address. */
export async function newStoryLinkAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const story = await db.customerStory.findFirst({ where: { id: String(formData.get("id") ?? ""), workspaceId: workspace.id, status: "asked" }, select: { id: true, name: true } });
  if (!story) back(false, "That customer has answered, or was taken off the list.");
  if (!(await room(workspace.id))) back(false, FULL);
  const link = await makeApprovalLink({ workspaceId: workspace.id, kind: STORY_KIND, targetKey: story.id, label: story.name, days: STORY_DAYS[1], userId: user.id });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "brand.story_asked", entityType: "customer_story", entityId: story.id, meta: { days: STORY_DAYS[1], linkId: link.id, again: true } });
  back(true, `New link made for ${story.name}, open for ${STORY_DAYS[1]} days. An earlier one no longer opens. Nothing was sent.`, here(story.id));
}

/** Words the company already has from a customer: an email, a review, a call. */
export async function addStoryAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const no = (msg: string): never => back(false, msg, "&add=typed");
  const name = oneLine(formData.get("name"), STORY_MAX.name);
  const words = cleanAnswer(formData.get("words")).slice(0, STORY_MAX.typed).trim();
  const naming = formData.get("naming");
  if (!name) no("Write the customer's name. If they don't want to be named, choose that below: it is then kept here only.");
  if (!words) no("The box for their words is empty.");
  if (naming !== "named" && naming !== "unnamed") no("Choose whether they may be named.");
  if (formData.get("agreed") !== "1") no("Tick that they agreed to this being published. Without their yes it can't be used.");
  const company = oneLine(formData.get("company"), STORY_MAX.company) || null;
  const answers: Said[] = [{ q: "What they said", a: words }];
  const hits = naming === "unnamed" ? tellsWho(words, { name, company }) : [];
  const now = new Date();
  const story = await db.customerStory.create({
    data: {
      workspaceId: workspace.id, typed: true, name, role: oneLine(formData.get("role"), STORY_MAX.role) || null, company, about: oneLine(formData.get("about"), STORY_MAX.about) || null,
      naming: String(naming), answers: JSON.stringify(answers), agreed: `${user.name ?? "An admin"} wrote this down and said the customer agreed to it being published.`, agreedAt: now, createdById: user.id,
      ...(hits.length ? { status: "waiting" } : { status: "inuse", decidedAt: now, decidedById: user.id }),
    },
    select: { id: true },
  });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "brand.story_typed", entityType: "customer_story", entityId: story.id, meta: { naming: String(naming), inUse: !hits.length } });
  if (hits.length) back(false, `The story is kept, and not in use yet: ${name} asked not to be named, and the words have ${tellNames(hits)} in them. Look at it below.`, here(story.id));
  back(true, "The story is in use. Your articles and posts may quote it from now on.", here(story.id));
}

/** Use it, with the sentences that stay ticked. Also changes what is left of one in use. */
export async function decideStoryAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const story = await db.customerStory.findFirst({ where: { id: String(formData.get("id") ?? ""), workspaceId: workspace.id, status: { not: "asked" } } });
  if (!story) back(false, "That story isn't here any more.");
  const said = readSaid(story.answers);
  const ticked = formData.getAll("keep").map(String);
  const kept = keptFrom(said, ticked);
  if (!kept.length) back(false, story.status === "inuse" ? "Every sentence was left out, so nothing was changed. To take the whole story out, press Stop using it." : "Every sentence is left out, so there is nothing to use. Tick what may be quoted.", here(story.id));
  const hits = story.naming === "named" ? [] : tellsWho(kept.map((k) => k.a).join(" "), story);
  if (hits.length && formData.get("sure") !== "1") back(false, `Nothing was changed: this customer asked not to be named, and the words have ${tellNames(hits)} in them. Leave those sentences out, or tick that they don't give away who it is.`, here(story.id));
  const all = said.every((x, i) => sentences(x.a).every((_, j) => ticked.includes(tick(i, j))));
  const now = new Date();
  await db.customerStory.updateMany({ where: { id: story.id, workspaceId: workspace.id }, data: { status: "inuse", kept: all ? null : JSON.stringify(kept), decidedById: user.id, ...(story.status === "inuse" ? {} : { decidedAt: now }) } });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "brand.story_in_use", entityType: "customer_story", entityId: story.id, meta: { whole: all, unnamed: story.naming !== "named" } });
  back(true, story.status === "inuse" ? "Saved. Only the ticked sentences are quoted from now on. What already quotes another one stays as it is." : "The story is in use. Your articles and posts may quote it from now on.", here(story.id));
}

/** No writer is told it any more. What already quotes it is named, never changed. */
export async function stopStoryAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const story = await db.customerStory.findFirst({ where: { id: String(formData.get("id") ?? ""), workspaceId: workspace.id, status: { in: ["waiting", "inuse"] } } });
  if (!story) back(false, "That story isn't in use any more.");
  await db.customerStory.updateMany({ where: { id: story.id, workspaceId: workspace.id }, data: { status: "off", decidedAt: new Date(), decidedById: user.id } });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "brand.story_stopped", entityType: "customer_story", entityId: story.id, meta: { was: story.status } });
  if (story.status === "waiting") back(true, `${story.name}'s story is set aside. Nothing uses it, and you can change your mind below.`, here(story.id));
  const n = usedCount(await usedIn(workspace.id, story));
  back(true, n ? "Nothing new will quote it. What already does is listed under the story: it stays as it is until you change it." : "Nothing will quote it any more. No article, post, script or picture here has its words in it.", here(story.id));
}

/** One of their lines as a picture, attached to a new post. Nothing is sent: the post is written and sent in Compose. */
export async function storyPictureAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const made = await makeStoryPicture(workspace.id, id, String(formData.get("line") ?? ""), user.id).catch((e) => { console.error("[stories] the picture wasn't made:", e); return "failed" as const; });
  if (made === "failed") back(false, "The picture couldn't be made or kept just now. Try again in a minute.", here(id));
  if (!made) back(false, "That line isn't in use any more, so no picture was made.", here(id));
  revalidatePath("/social/media");
  redirect(`/social/compose?story=${encodeURIComponent(id)}&media=${encodeURIComponent(made.mediaId)}`);
}

/** The customer's Send, without a session: the TOKEN is the permission, checked again here. A refusal comes back as a sentence. */
export async function sendStoryAction(_: { error: string } | null, formData: FormData): Promise<{ error: string } | null> {
  const token = String(formData.get("token") ?? "").slice(0, 200);
  const r = await takeStory(token, (k) => formData.get(k));
  if (!r.ok) return { error: r.message };
  for (const p of [STORIES_AT, "/inbox"]) revalidatePath(p);
  redirect(`/s/${encodeURIComponent(token)}`);
}
