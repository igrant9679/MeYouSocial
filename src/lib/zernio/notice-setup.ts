import { db } from "@/lib/db";
import { getWorkspaceSettingRaw, setPlatformSetting, setWorkspaceSetting } from "@/lib/settings";
import { getZernioConfig, ZernioError } from "@/lib/zernio/config";
import { LAST_NOTICE_KEY, NOTICE_EVENTS, NOTICE_SECRET_KEY, newNoticeSecret } from "@/lib/zernio/notices";
import { v2CreateWebhook, v2ListWebhooks, v2TestWebhook, v2UpdateWebhook, v2WebhookSecret } from "@/lib/zernio/v2";

/**
 * The version 2 webhook, set up from here (2026-12-26) — on a person's press only. One per Zernio account: the platform's
 * for every workspace on its key, and one for each workspace that brought its own key (`workspaceId`), whose notices can
 * then only change that workspace.
 *
 * A webhook that already points here is taken over as it is: its secret is read, never replaced, because something else
 * may be checking with it.
 */
export const NOTICE_PATH = "/api/zernio/webhook";

export type SetupResult = { ok: boolean; message: string };

async function secretOf(workspaceId: string | null): Promise<string> {
  if (workspaceId) return getWorkspaceSettingRaw(workspaceId, NOTICE_SECRET_KEY);
  return (await db.setting.findUnique({ where: { key: NOTICE_SECRET_KEY } }))?.value ?? "";
}
const keep = (workspaceId: string | null, value: string) =>
  workspaceId ? setWorkspaceSetting(workspaceId, NOTICE_SECRET_KEY, value) : setPlatformSetting(NOTICE_SECRET_KEY, value);

/** Forget the webhook of a Zernio account this app no longer uses: its notices would vouch for a sender that is gone. */
export async function forgetNotices(workspaceId: string | null): Promise<void> {
  for (const key of [NOTICE_SECRET_KEY, LAST_NOTICE_KEY]) await (workspaceId ? setWorkspaceSetting(workspaceId, key, "") : setPlatformSetting(key, ""));
}

export async function setUpNotices(origin: string, workspaceId: string | null): Promise<SetupResult> {
  if (!/^https:\/\//.test(origin) && process.env.NODE_ENV === "production" && !process.env.ZERNIO_V2_BASE_URL) return { ok: false, message: "Zernio only delivers to an https address, so this has to be done on the live site." };
  // ⚠ The platform's own key, not this workspace's: with no workspace named, only the platform's is read.
  const cfg = await getZernioConfig(workspaceId);
  if (!cfg) return { ok: false, message: "Save the Zernio API key first." };
  const url = `${origin}${NOTICE_PATH}`;
  try {
    const mine = (await v2ListWebhooks(cfg)).find((w) => w.payloadVersion === 2 && w.url.replace(/\/+$/, "") === url);
    let id: string;
    if (mine) {
      id = mine.id;
      const secret = await v2WebhookSecret(cfg, id);
      if (!secret) return { ok: false, message: "Zernio already has a version 2 webhook for this address, but this key isn't allowed to read its secret. Use a key made by the owner or an admin of the Zernio account." };
      if (secret !== (await secretOf(workspaceId))) await keep(workspaceId, secret);
      const events = [...new Set([...mine.events, ...NOTICE_EVENTS])];
      if (!mine.isActive || events.length !== mine.events.length) await v2UpdateWebhook(cfg, id, { events, isActive: true });
    } else {
      // Stored before Zernio has it, so the first delivery already checks out.
      const secret = newNoticeSecret();
      await keep(workspaceId, secret);
      id = await v2CreateWebhook(cfg, { name: "MeYouSocial Publisher", url, secret, events: [...NOTICE_EVENTS] });
    }
    const t = await v2TestWebhook(cfg, id);
    return t.delivered
      ? { ok: true, message: `Zernio's version 2 webhook is ${mine ? "in place" : "set up"}, and its test notice arrived.` }
      : { ok: false, message: `The webhook is ${mine ? "there" : "set up"}, but Zernio's test notice didn't get through: ${t.error ?? "no reason given"}. Press the button again to test it once more.` };
  } catch (e) {
    const why = e instanceof ZernioError || e instanceof Error ? e.message : String(e);
    return { ok: false, message: `The webhook couldn't be set up. ${why}` };
  }
}
