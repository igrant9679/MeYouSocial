"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole, isPlatformOperator } from "@/lib/acl";
import { db } from "@/lib/db";
import { OWN, PICKABLE, refreshLent } from "@/lib/social/account-shares";
import { getPublicUrl } from "@/lib/public-url";
import {
  hostedAuthLink,
  unipileConfigured,
  EMAIL_PROVIDERS,
} from "@/lib/unipile";

/**
 * Connect an EMAIL mailbox through Unipile's hosted-auth wizard.
 *
 * Unipile is email-only since 2026-07-26 — social moved to Zernio, which
 * supports the networks this product needs. Unipile stays because Zernio has no
 * email channel and Railway blocks outbound SMTP.
 */
export async function connectAccountAction() {
  const { workspace } = await requireRole("ADMIN");
  if (!(await unipileConfigured())) redirect("/admin/connections?err=unconfigured");

  const origin = await getPublicUrl();
  // `<workspaceId>:<nonce>` — the callback accepts this exact value once.
  const { issueHostedAuthState } = await import("@/lib/unipile/accounts");
  const state = await issueHostedAuthState(workspace.id);
  let url: string;
  try {
    url = await hostedAuthLink({
      providers: EMAIL_PROVIDERS,
      name: state,
      notifyUrl: `${origin}/api/unipile/webhook`,
      successUrl: `${origin}/admin/connections?connected=1`,
      failureUrl: `${origin}/admin/connections?failed=1`,
    });
  } catch (e) {
    redirect(`/admin/connections?err=${encodeURIComponent(e instanceof Error ? e.message : "link failed")}`);
  }
  redirect(url);
}

/**
 * Start Zernio's OAuth flow for one platform, scoped to this workspace's
 * profile. The profile is created on first use.
 */
export async function connectSocialAccountAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const platform = String(formData.get("platform") ?? "").toLowerCase();
  const { platformFor, zernioConfigured } = await import("@/lib/zernio");
  if (!platformFor(platform)) redirect("/admin/connections?err=" + encodeURIComponent("Unknown platform."));
  if (!(await zernioConfigured(workspace.id))) {
    redirect("/admin/connections?err=" + encodeURIComponent("Zernio isn't configured yet — add the API key below."));
  }

  let url: string;
  try {
    const { connectLinkFor } = await import("@/lib/zernio/accounts");
    url = await connectLinkFor(workspace.id, platform, "/admin/connections?connected=1");
  } catch (e) {
    redirect(`/admin/connections?err=${encodeURIComponent(e instanceof Error ? e.message : "connect failed")}`);
  }
  redirect(url);
}

/** Re-read this workspace's accounts from Zernio — the reconcile path. */
export async function syncSocialAccountsAction() {
  const { workspace } = await requireRole("ADMIN");
  const { syncZernioAccounts } = await import("@/lib/zernio/accounts");
  try {
    const { found, removed, profileId, adopted } = await syncZernioAccounts(workspace.id);
    revalidatePath("/admin/connections");
    redirect(
      "/admin/connections?ok=" +
        encodeURIComponent(
          (found
            ? `${workspace.name}: mirrored ${found} account${found === 1 ? "" : "s"} from Zernio${removed ? `; ${removed} no longer connected` : ""}.`
            : `${workspace.name}: Zernio reports no accounts under this profile yet.`) +
            // Naming the workspace and the newly-bound profile is what makes a
            // wrong-workspace refresh obvious immediately.
            (adopted ? ` Bound to Zernio profile ${profileId} — accounts now belong to ${workspace.name}.` : ""),
        ),
    );
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // redirect() control flow
    redirect("/admin/connections?err=" + encodeURIComponent(e instanceof Error ? e.message : "sync failed"));
  }
}

/**
 * Mirror the Unipile team's mailboxes into this workspace — the email-side
 * equivalent of syncSocialAccountsAction.
 *
 * Names the workspace in the confirmation for the same reason the Zernio one
 * does: Unipile credentials are platform-level, so this decides which tenant
 * owns a mailbox, and the active workspace is a cookie that may not be the one
 * you think.
 */
export async function syncMailboxesAction() {
  const { workspace, user } = await requireRole("ADMIN");
  const { syncUnipileMailboxes } = await import("@/lib/unipile/accounts");
  // Nobody adopts unclaimed mailboxes by refreshing — not even the operator, whose
  // active workspace is just a cookie. They wait on Unclaimed accounts (E-SEC-15).
  const operator = isPlatformOperator(user.email);
  try {
    const { found, adopted, skipped, unclaimed, addresses } = await syncUnipileMailboxes(workspace.id, { adoptUnclaimed: false });
    revalidatePath("/admin/connections");
    const detail = addresses.length ? ` (${addresses.join(", ")})` : "";
    const waiting = unclaimed
      ? ` ${unclaimed} other mailbox${unclaimed === 1 ? "" : "es"} on the shared account belong${unclaimed === 1 ? "s" : ""} to no workspace yet — ${operator ? "assign them on Settings → Workspaces → Unclaimed accounts." : "the platform administrator assigns those."}`
      : "";
    redirect(
      "/admin/connections?ok=" +
        encodeURIComponent(
          adopted
            ? `${workspace.name}: refreshed ${adopted} mailbox${adopted === 1 ? "" : "es"} from Unipile${detail}.` +
              (operator && skipped ? ` ${skipped} already belong to another workspace and were left alone.` : "") + waiting
            : found
              ? `No mailbox on the shared account is connected to ${workspace.name} yet — connect one with the button below.${waiting}`
              : "Unipile reports no mailboxes yet — connect one with the button below.",
        ),
    );
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // redirect() control flow
    redirect("/admin/connections?err=" + encodeURIComponent(e instanceof Error ? e.message : "mailbox sync failed"));
  }
}

export async function disconnectAccountAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const id = String(formData.get("id") ?? "");
  await db.unipileAccount.deleteMany({ where: { id, workspaceId: workspace.id } });
  revalidatePath("/admin/connections");
  redirect("/admin/connections?ok=disconnected");
}

/**
 * Forget a social account locally.
 *
 * Marks it disconnected rather than deleting: SocialPostTarget rows reference
 * the account id, and history has to stay readable. Revoking the OAuth grant
 * itself happens in Zernio.
 */
export async function disconnectSocialAccountAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const id = String(formData.get("id") ?? "");
  await db.zernioAccount.updateMany({ where: { id, workspaceId: workspace.id, ...OWN }, data: { status: "disconnected" } });
  // The workspaces that borrow it can't post to it either, until it is connected again here.
  await refreshLent(workspace.id);
  revalidatePath("/admin/connections");
  redirect("/admin/connections?ok=disconnected");
}

/** Make an email account the default sender for its provider. */
export async function setDefaultAccountAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const id = String(formData.get("id") ?? "");
  const row = await db.unipileAccount.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!row) redirect("/admin/connections");
  await db.$transaction([
    db.unipileAccount.updateMany({
      where: { workspaceId: workspace.id, kind: row.kind, provider: row.provider },
      data: { isDefault: false },
    }),
    db.unipileAccount.update({ where: { id: row.id }, data: { isDefault: true } }),
  ]);
  revalidatePath("/admin/connections");
  redirect("/admin/connections?ok=default");
}

/** Make a social account the default poster for its platform. */
export async function setDefaultSocialAccountAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const id = String(formData.get("id") ?? "");
  const row = await db.zernioAccount.findFirst({ where: { id, workspaceId: workspace.id, ...PICKABLE } });
  if (!row) redirect("/admin/connections");
  await db.$transaction([
    db.zernioAccount.updateMany({ where: { workspaceId: workspace.id, platform: row.platform }, data: { isDefault: false } }),
    db.zernioAccount.update({ where: { id: row.id }, data: { isDefault: true } }),
  ]);
  revalidatePath("/admin/connections");
  redirect("/admin/connections?ok=default");
}

// ── Zernio credentials (platform operator) ───────────────────────────────────

/**
 * Save the Zernio API key — but only after proving it works.
 *
 * Same house pattern as Drive storage / GSC / GA4, and the lesson from the old
 * Unipile card, which saved unvalidated so a typo surfaced much later as a
 * mystery failure somewhere else.
 */
export async function saveZernioConfigAction(formData: FormData) {
  await requirePlatformOperator();
  const { setPlatformSetting } = await import("@/lib/settings");
  const { probeZernioCredentials } = await import("@/lib/zernio");

  const apiKey = String(formData.get("apiKey") ?? "").trim();
  const force = String(formData.get("force") ?? "") === "on";
  if (!apiKey) redirect("/admin/connections?err=" + encodeURIComponent("Paste your Zernio API key."));

  const probe = await probeZernioCredentials(apiKey);
  if (!probe.ok && !force) {
    redirect("/admin/connections?err=" + encodeURIComponent(`Not saved — ${probe.message}`));
  }
  const { getZernioConfig } = await import("@/lib/zernio/config");
  const { forgetNotices } = await import("@/lib/zernio/notice-setup");
  if ((await getZernioConfig(null))?.apiKey !== apiKey) await forgetNotices(null);
  await setPlatformSetting("zernio:api_key", apiKey);

  const secret = String(formData.get("webhookSecret") ?? "").trim();
  if (secret) await setPlatformSetting("zernio:webhook_secret", secret);

  revalidatePath("/admin/connections");
  revalidatePath("/social", "layout");
  redirect(
    "/admin/connections?ok=" +
      encodeURIComponent(probe.ok ? probe.message : `Saved without verifying — ${probe.message}`),
  );
}

/**
 * Save THIS WORKSPACE's own Zernio key (workspace tier beats the platform key
 * on read). Needed since 2026-08-06: Zernio serves exactly one user's accounts
 * per key, so two tenants whose accounts were connected by different Zernio
 * users cannot share one key — whichever connected last worked and the other
 * 403'd. Workspace ADMIN may save it (keys per tenant, the house rule).
 */
export async function saveWorkspaceZernioKeyAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const { setWorkspaceSetting } = await import("@/lib/settings");
  const { probeZernioCredentials } = await import("@/lib/zernio");

  const apiKey = String(formData.get("apiKey") ?? "").trim();
  const force = String(formData.get("force") ?? "") === "on";
  // The signing secret of a webhook in THIS workspace's own Zernio account
  // (SOC-15). Deliveries it verifies can only change this workspace.
  const webhookSecret = String(formData.get("webhookSecret") ?? "").trim();
  if (!apiKey && webhookSecret) {
    const { getWorkspaceSettingRaw } = await import("@/lib/settings");
    if (!(await getWorkspaceSettingRaw(workspace.id, "zernio:api_key"))) {
      redirect("/admin/connections?err=" + encodeURIComponent("Save this workspace's own Zernio key first — the webhook secret belongs with it."));
    }
    await setWorkspaceSetting(workspace.id, "zernio:webhook_secret", webhookSecret);
    revalidatePath("/admin/connections");
    redirect("/admin/connections?ok=" + encodeURIComponent(`Webhook secret saved for ${workspace.name}.`));
  }
  if (!apiKey) redirect("/admin/connections?err=" + encodeURIComponent("Paste the Zernio API key for this workspace."));

  const probe = await probeZernioCredentials(apiKey);
  if (!probe.ok && !force) {
    redirect("/admin/connections?err=" + encodeURIComponent(`Not saved — ${probe.message}`));
  }
  const { getWorkspaceSettingRaw } = await import("@/lib/settings");
  const { forgetNotices } = await import("@/lib/zernio/notice-setup");
  if ((await getWorkspaceSettingRaw(workspace.id, "zernio:api_key")) !== apiKey) await forgetNotices(workspace.id);
  await setWorkspaceSetting(workspace.id, "zernio:api_key", apiKey);
  if (webhookSecret) await setWorkspaceSetting(workspace.id, "zernio:webhook_secret", webhookSecret);
  revalidatePath("/admin/connections");
  revalidatePath("/social", "layout");
  redirect(
    "/admin/connections?ok=" +
      encodeURIComponent(
        `${workspace.name} now uses its own Zernio key. ` + (probe.ok ? probe.message : `Saved without verifying — ${probe.message}`),
      ),
  );
}

export async function clearWorkspaceZernioKeyAction() {
  const { workspace } = await requireRole("ADMIN");
  const { setWorkspaceSetting } = await import("@/lib/settings");
  await setWorkspaceSetting(workspace.id, "zernio:api_key", "");
  await setWorkspaceSetting(workspace.id, "zernio:webhook_secret", "");
  await (await import("@/lib/zernio/notice-setup")).forgetNotices(workspace.id);
  revalidatePath("/admin/connections");
  redirect("/admin/connections?ok=" + encodeURIComponent(`${workspace.name} falls back to the platform Zernio key.`));
}

/** Re-probe the stored key and report exactly what Zernio says. */
export async function testZernioConfigAction() {
  await requirePlatformOperator();
  const { getSetting } = await import("@/lib/settings");
  const { probeZernioCredentials } = await import("@/lib/zernio");
  const key = (await getSetting("zernio:api_key")) || process.env.ZERNIO_API_KEY || "";
  if (!key) redirect("/admin/connections?err=" + encodeURIComponent("No Zernio API key is stored yet."));
  const probe = await probeZernioCredentials(key);
  redirect(`/admin/connections?${probe.ok ? "ok" : "err"}=` + encodeURIComponent(probe.message));
}

export async function clearZernioConfigAction() {
  await requirePlatformOperator();
  const { setPlatformSetting } = await import("@/lib/settings");
  await setPlatformSetting("zernio:api_key", "");
  await setPlatformSetting("zernio:webhook_secret", "");
  await (await import("@/lib/zernio/notice-setup")).forgetNotices(null);
  revalidatePath("/admin/connections");
  redirect("/admin/connections?ok=" + encodeURIComponent("Zernio credentials cleared."));
}

// ── Version 2 of Zernio's API (2026-12-26) ───────────────────────────────────

const V2_BACK = "/admin/connections#zernio-v2";
/** The card is far down the page, so what came of a press is said on it, not at the top. */
function v2Back(kind: "ok" | "err", text: string): never {
  redirect(`/admin/connections?v2${kind}=${encodeURIComponent(text)}#zernio-v2`);
}

/** Move one stage to version 1, to version 2 for the workspace in use, or to version 2 for all. */
export async function setZernioStageAction(formData: FormData) {
  const { user, workspace } = await requirePlatformOperator();
  const { ZERNIO_STAGES, ZERNIO_V2_KEY, readStages, stageOn, withStage } = await import("@/lib/zernio/version");
  const { STAGE_COPY, noticeSender } = await import("@/lib/zernio/v2-card");
  const { setPlatformSetting } = await import("@/lib/settings");
  const stage = ZERNIO_STAGES.find((s) => s === String(formData.get("stage")));
  const choice = (["v1", "here", "all"] as const).find((c) => c === String(formData.get("choice")));
  if (!stage || !choice) redirect(V2_BACK);

  if (stage === "notices" && choice !== "v1") {
    // Listened to only once it has been heard: before that, turning it on would be asking for silence.
    const { lastNotice } = await import("@/lib/zernio/notices-apply");
    const from = choice === "all" ? null : await noticeSender(workspace.id);
    if (!(await lastNotice(from))) v2Back("err", "Not changed: no version 2 notice has arrived from Zernio yet. Set up the webhook first — the button below does it, and tests it.");
  }
  // Read past the cache: another replica's change must not be undone by this one's copy.
  const row = await db.setting.findUnique({ where: { key: ZERNIO_V2_KEY }, select: { value: true } });
  const was = readStages(row?.value);
  const next = withStage(was, stage, choice, workspace.id);
  await setPlatformSetting(ZERNIO_V2_KEY, JSON.stringify(next));
  const { writeAudit } = await import("@/lib/governance");
  await writeAudit({
    workspaceId: workspace.id, actorId: user.id, action: "zernio.version_changed", entityType: "setting", entityId: ZERNIO_V2_KEY,
    meta: { stage, choice, was: stageOn(was, stage, workspace.id) ? "v2" : "v1", everywhere: next[stage] === "all" },
  });
  revalidatePath("/admin/connections");
  v2Back("ok", `${STAGE_COPY[stage].name}: ${choice === "v1" ? "version 1 for every workspace" : choice === "all" ? "version 2 for every workspace" : `version 2 for ${workspace.name}`}.`);
}

/** Make (or take over) the version 2 webhook in Zernio, and have Zernio test it. `tier`: the platform's, or this workspace's own. */
export async function setUpZernioNoticesAction(formData: FormData) {
  const { user, workspace } = await requirePlatformOperator();
  const own = String(formData.get("tier")) === "workspace";
  if (own) {
    const { getWorkspaceSettingRaw } = await import("@/lib/settings");
    if (!(await getWorkspaceSettingRaw(workspace.id, "zernio:api_key"))) v2Back("err", `${workspace.name} uses the platform's Zernio key, so the platform's webhook covers it.`);
  }
  const { setUpNotices } = await import("@/lib/zernio/notice-setup");
  const r = await setUpNotices(await getPublicUrl(), own ? workspace.id : null);
  const { writeAudit } = await import("@/lib/governance");
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "zernio.webhook_set_up", entityType: "setting", entityId: "zernio_v2:webhook_secret", meta: { tier: own ? "workspace" : "platform", ok: r.ok } });
  revalidatePath("/admin/connections");
  v2Back(r.ok ? "ok" : "err", r.message);
}

/** Ask both versions for this workspace's accounts, posts and results, and say what differs. Changes nothing. */
export async function compareZernioVersionsAction() {
  const { workspace } = await requirePlatformOperator();
  const ws = await db.workspace.findUnique({ where: { id: workspace.id }, select: { zernioProfileId: true } });
  if (!ws?.zernioProfileId) v2Back("err", `${workspace.name} has no Zernio profile yet, so there is nothing to compare.`);
  const { compareVersions } = await import("@/lib/zernio/compare");
  const r = await compareVersions(ws.zernioProfileId, workspace.id).catch((e: unknown) => ({ same: false, text: `The two versions couldn't be compared. ${e instanceof Error ? e.message : String(e)}` }));
  v2Back(r.same ? "ok" : "err", `${workspace.name}, last 30 days. ${r.text}`);
}

/**
 * Platform-operator only: save the Unipile DSN + API key (one account serves
 * every tenant). Gated to BOOTSTRAP_ADMIN_EMAIL like storage.
 */
/** Only the platform operator may touch the shared Unipile credentials. */
async function requirePlatformOperator() {
  const ctx = await requireRole("ADMIN");
  if (!isPlatformOperator(ctx.user.email)) {
    redirect("/admin/connections?err=" + encodeURIComponent("These credentials are managed by the platform operator."));
  }
  return ctx;
}

/**
 * Save the Unipile DSN + API key — but only after proving they work.
 *
 * Both fields are taken together in one form, because neither is testable
 * alone: a DSN with no key can't be called, and a key with no DSN has nowhere
 * to go. The previous two-form version saved each unvalidated and always said
 * "Saved", so a typo surfaced much later as a mystery failure somewhere else.
 *
 * Nothing is persisted unless the probe succeeds, EXCEPT via the explicit
 * `force` escape hatch — kept because a probe can fail for reasons that aren't
 * the credentials (Unipile down, egress hiccup), and refusing to let an
 * operator store a key they know is right would be its own trap.
 */
export async function saveUnipileConfigAction(formData: FormData) {
  await requirePlatformOperator();
  const { setPlatformSetting, getSetting } = await import("@/lib/settings");
  const { probeUnipileCredentials } = await import("@/lib/unipile");

  const dsn = String(formData.get("dsn") ?? "").trim();
  const rawKey = String(formData.get("apiKey") ?? "").trim();
  const force = String(formData.get("force") ?? "") === "on";

  if (!dsn && !rawKey) {
    redirect("/admin/connections?err=" + encodeURIComponent("Enter the DSN and API key from dashboard.unipile.com."));
  }
  // A blank key field means "keep the stored one" — so the DSN can be corrected
  // without re-pasting a secret the operator may no longer have to hand.
  const apiKey = rawKey || (await getSetting("unipile:api_key"));
  if (!apiKey) {
    redirect("/admin/connections?err=" + encodeURIComponent("An API key is required the first time."));
  }

  const probe = await probeUnipileCredentials(dsn, apiKey);
  if (!probe.ok && !force) {
    redirect("/admin/connections?err=" + encodeURIComponent(`Not saved — ${probe.message}`));
  }

  await setPlatformSetting("unipile:dsn", dsn);
  if (rawKey) await setPlatformSetting("unipile:api_key", rawKey);

  revalidatePath("/admin/connections");
  revalidatePath("/social", "layout");
  redirect(
    "/admin/connections?ok=" +
      encodeURIComponent(probe.ok ? probe.message : `Saved without verifying — ${probe.message}`),
  );
}

/** Clear the stored credentials. Connected accounts are left alone. */
export async function clearUnipileConfigAction() {
  await requirePlatformOperator();
  const { setPlatformSetting } = await import("@/lib/settings");
  await setPlatformSetting("unipile:dsn", "");
  await setPlatformSetting("unipile:api_key", "");
  revalidatePath("/admin/connections");
  redirect("/admin/connections?ok=" + encodeURIComponent("Unipile credentials cleared."));
}

/** Re-probe what's already stored, and report exactly what Unipile says. */
export async function testUnipileConfigAction() {
  await requirePlatformOperator();
  const { getSetting } = await import("@/lib/settings");
  const { probeUnipileCredentials } = await import("@/lib/unipile");
  // Same precedence the client itself uses: stored Setting, then env fallback.
  const dsn = (await getSetting("unipile:dsn")) || process.env.UNIPILE_DSN || "";
  const apiKey = (await getSetting("unipile:api_key")) || process.env.UNIPILE_API_KEY || "";
  if (!dsn || !apiKey) {
    redirect("/admin/connections?err=" + encodeURIComponent("Nothing to test — no DSN or API key is stored yet."));
  }
  const probe = await probeUnipileCredentials(dsn, apiKey);
  redirect(`/admin/connections?${probe.ok ? "ok" : "err"}=` + encodeURIComponent(probe.message));
}
