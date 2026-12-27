"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { setWorkspaceSetting } from "@/lib/settings";
import { writeAudit } from "@/lib/governance";
import { newSecret } from "@/lib/membership/signature";
import { assertPublicUrl } from "@/lib/net/safe-fetch";
import { addressProblem, HOOK_EVENTS, hookKey, MAX_HOOKS, shownAddress } from "@/lib/outgoing/events";
import { eventFor, loadHooks, newHookId, postEvent, saveAbout, type Hook } from "@/lib/outgoing/send";

/** Settings → Other tools (roadmap step 5, 2026-12-26). ADMIN: an address given here is told what this workspace publishes. */

const PAGE = "/admin/other-tools";

function done(msg: string, ok: boolean, extra = ""): never {
  revalidatePath(PAGE);
  redirect(`${PAGE}?${extra}${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg.slice(0, 400))}`);
}

const picked = (f: FormData) => HOOK_EVENTS.filter((e) => f.get(`e_${e}`) === "on");
const nameOf = (f: FormData) => String(f.get("name") ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

async function test(workspaceId: string, hook: Pick<Hook, "url" | "secret">) {
  return postEvent(hook, await eventFor(workspaceId, "test", { message: "A test from Publisher. Nothing was published." }));
}

async function mine(f: FormData): Promise<{ workspaceId: string; userId: string; hook: Hook }> {
  const { workspace, user } = await requireRole("ADMIN");
  const hook = (await loadHooks(workspace.id)).find((h) => h.id === String(f.get("id") ?? ""));
  if (!hook) done("That address was already removed.", false);
  return { workspaceId: workspace.id, userId: user.id, hook: hook! };
}

const audit = (workspaceId: string, actorId: string, action: string, meta: Record<string, unknown>) =>
  writeAudit({ workspaceId, actorId, action, entityType: "workspace", entityId: workspaceId, meta });

export async function addHookAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const url = String(formData.get("url") ?? "").trim();
  const name = nameOf(formData);
  const events = picked(formData);
  const problem = !name ? "Give it a name, so you know what it is later." : addressProblem(url) ?? (events.length ? null : "Pick at least one thing to be told about.");
  if (problem) done(`Not added. ${problem}`, false);
  const hooks = await loadHooks(workspace.id);
  if (hooks.length >= MAX_HOOKS) done(`Not added. A workspace can have ${MAX_HOOKS} addresses: remove one first.`, false);
  if (hooks.some((h) => h.url === url)) done("Not added. That address is already here.", false);
  let unsafe: string | null = null;
  try { await assertPublicUrl(url); } catch (e) { unsafe = e instanceof Error ? e.message : "that address can't be reached"; }
  if (unsafe) done(`Not added. ${unsafe}`, false);
  const id = newHookId();
  const secret = newSecret();
  await setWorkspaceSetting(workspace.id, hookKey(id, "webhook_url"), url);
  await setWorkspaceSetting(workspace.id, hookKey(id, "webhook_secret"), secret);
  // Last: an address with no settings isn't listed, so a half-made one is never sent to.
  await saveAbout(workspace.id, id, { name, events, on: true, at: new Date().toISOString() });
  await audit(workspace.id, user.id, "hooks.added", { name, address: shownAddress(url), events });
  const v = await test(workspace.id, { url, secret });
  done(v.ok ? `“${name}” is added, and it answered a test.` : `“${name}” is added, but the test didn't get through: ${v.why}.`, v.ok);
}

export async function saveHookAction(formData: FormData) {
  const { workspaceId, userId, hook } = await mine(formData);
  const name = nameOf(formData) || hook.about.name;
  const events = picked(formData);
  if (!events.length) done("Not saved. Pick at least one thing, or turn the address off.", false);
  await saveAbout(workspaceId, hook.id, { ...hook.about, name, events });
  await audit(workspaceId, userId, "hooks.changed", { name, events });
  done(`“${name}” is saved.`, true);
}

export async function switchHookAction(formData: FormData) {
  const { workspaceId, userId, hook } = await mine(formData);
  const on = !hook.about.on;
  await saveAbout(workspaceId, hook.id, { ...hook.about, on });
  await audit(workspaceId, userId, on ? "hooks.turned_on" : "hooks.turned_off", { name: hook.about.name });
  done(on ? `“${hook.about.name}” is on again. What happened while it was off isn't sent.` : `“${hook.about.name}” is off. Nothing goes there until you turn it on.`, true);
}

export async function testHookAction(formData: FormData) {
  const { workspaceId, hook } = await mine(formData);
  const v = await test(workspaceId, hook);
  done(v.ok ? `“${hook.about.name}” got the test and answered ${v.status}.` : `The test didn't get through to “${hook.about.name}”: ${v.why}.`, v.ok);
}

export async function newHookSecretAction(formData: FormData) {
  const { workspaceId, userId, hook } = await mine(formData);
  await setWorkspaceSetting(workspaceId, hookKey(hook.id, "webhook_secret"), newSecret());
  await audit(workspaceId, userId, "hooks.new_secret", { name: hook.about.name });
  done(`“${hook.about.name}” has a new signing secret. The old one stopped working just now: put the new one in the other tool.`, true, `secret=${hook.id}&`);
}

export async function removeHookAction(formData: FormData) {
  const { workspaceId, userId, hook } = await mine(formData);
  for (const part of ["about", "webhook_url", "webhook_secret"] as const) await setWorkspaceSetting(workspaceId, hookKey(hook.id, part), "");
  await audit(workspaceId, userId, "hooks.removed", { name: hook.about.name, address: shownAddress(hook.url) });
  done(`“${hook.about.name}” is removed. Nothing more goes there.`, true);
}
