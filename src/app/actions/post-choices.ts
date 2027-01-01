"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { pressSays } from "@/lib/press-says";
import { getSetting, setWorkspaceSetting } from "@/lib/settings";
import { ABOUT_KEY, aboutLine, readAbout } from "@/lib/social/about-us";
import { FULLER_KEY, readFuller } from "@/lib/social/fuller";
import { LEAD_TO_KEY, leadLine } from "@/lib/social/lead-to";
import { leadTo, leadValue, readLeadForm } from "@/lib/social/lead-to-data";
import { CHOICES_PAGE, readChoices, savedLine, type PostChoices } from "@/lib/social/post-choices";

/**
 * Settings → Automation → Automatic posts: the three choices, one Save, all or nothing (a page that can't be opened keeps the rest back).
 * ⚠ A refusal is the answer, not a redirect: a new address draws the page afresh, and everything chosen was gone with it.
 * ⚠ Only what changed is written: a stored choice, even "as it comes", tells the Inbox's "Not in use yet" somebody decided it.
 */
export async function savePostChoicesAction(_was: string | null, formData: FormData): Promise<string | null> {
  const { workspace } = await requireRole("ADMIN");
  let sent: unknown = null;
  try { sent = JSON.parse(String(formData.get("choices") ?? "")); } catch { /* answered below */ }
  if (!sent || typeof sent !== "object") return "Your choices didn't arrive whole. Press Save again.";
  const form = readChoices(sent);
  const [aboutRaw, lead, fullerRaw] = await Promise.all([getSetting(ABOUT_KEY, workspace.id), leadTo(workspace.id), getSetting(FULLER_KEY, workspace.id)]);
  const was: PostChoices = { about: readAbout(aboutRaw), lead, fuller: readFuller(fullerRaw) };
  const read = await readLeadForm(workspace.id, form.lead);
  if (!read.ok) return read.message;
  const now: PostChoices = { about: { every: form.every, also: form.also }, lead: read.to, fuller: form.fuller };
  if (aboutLine(was.about) !== aboutLine(now.about) || was.about.also.join("\n") !== now.about.also.join("\n")) await setWorkspaceSetting(workspace.id, ABOUT_KEY, JSON.stringify(now.about));
  if (leadValue(was.lead) !== leadValue(now.lead)) await setWorkspaceSetting(workspace.id, LEAD_TO_KEY, leadValue(now.lead));
  if (was.fuller.join() !== now.fuller.join()) await setWorkspaceSetting(workspace.id, FULLER_KEY, now.fuller.join(","));
  revalidatePath("/setup", "layout");
  revalidatePath("/social", "layout");
  revalidatePath("/ideas", "layout");
  const active = await db.topic.findMany({ where: { workspaceId: workspace.id, status: "active" }, select: { id: true } });
  pressSays(CHOICES_PAGE, "ok", savedLine(was, now, leadLine(now.lead, active.map((t) => t.id))));
}
