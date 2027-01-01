/**
 * The settings one workspace can share with another one of the same company (2026-12-31, the owner's "I also want to be
 * able to share Connected accounts and other settings"). Pure: the rules are in lib/settings-shares.ts.
 *
 * ⚠ An ALLOWLIST of choices that say how work is done. Never a connection, a key, a mailbox, a website or a place notices
 * go (those are an identity, or are shared on a page of their own), never what the engine does by itself or how much (each
 * workspace has its own pace), and not the time zone: changing it moves every posting slot.
 * `rules` also carries the Tone guardrails, which are a column of Brand (lib/house-rules.ts), not a setting row.
 */
export type SettingsGroupId = "posts" | "links" | "articles" | "pictures" | "rules";
export type SettingsGroup = { id: SettingsGroupId; name: string; what: string; keys: readonly string[] };

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  { id: "posts", name: "Approval and the AI label", what: "whether social posts wait for an admin, and which carry the networks' Made with AI label", keys: ["social:require_approval", "social:made_with_ai"] },
  { id: "rules", name: "Writing rules", what: "the Tone guardrails, and whether posts and articles are checked against them", keys: ["social:brand_check"] },
  { id: "articles", name: "When articles go out", what: "the publish day and the publishing hours", keys: ["autopilot:publish_day", "autopilot:publish_hours"] },
  { id: "links", name: "Link tagging and post categories", what: "the UTM tags on links, and the list of categories", keys: ["social:utm_enabled", "social:utm_source", "social:utm_medium", "social:utm_campaign", "social:categories"] },
  { id: "pictures", name: "How post pictures look", what: "the picture style, the frame and its network icons; colours, logo, handle and website stay each workspace's own", keys: ["social:image_style", "social:frame", "social:frame_icons"] },
];

const BY_KEY = new Map(SETTINGS_GROUPS.flatMap((g) => g.keys.map((k) => [k, g.id] as const)));
/** The group a setting travels with, or null when it is never shared. */
export const groupOfKey = (key: string): SettingsGroupId | null => BY_KEY.get(key) ?? null;
export const settingsGroup = (id: string): SettingsGroup | undefined => SETTINGS_GROUPS.find((g) => g.id === id);

/** How a share is stored: a KeyShare row under this key (lib/key-shares.ts lists only the `api_key:` ones). */
export const SETTINGS_SHARE = "settings:";
export const shareRowKey = (id: SettingsGroupId): string => `${SETTINGS_SHARE}${id}`;
export const groupOfRow = (key: string): SettingsGroup | undefined => (key.startsWith(SETTINGS_SHARE) ? settingsGroup(key.slice(SETTINGS_SHARE.length)) : undefined);

/** What a page or an action says when the setting comes from another workspace. */
export const heldSentence = (group: SettingsGroup, from: string): string =>
  `${group.name}: this workspace uses ${from}'s. Change it there, or stop using it under Settings → Workspace.`;
