/**
 * The first-day list on the Inbox (2026-12-30, the owner's "Yes" to a first-day checklist): what a new workspace needs
 * before Publisher can work for it, in order, each step ticked by what the workspace HAS — never by a click, so it can't
 * say done about something that isn't. Pure; `npm run eval:first-day`. The reads are in lib/first-day-data.ts and the
 * card is components/FirstDay.tsx.
 *
 * It shows to an admin of a workspace that signed up (`signupSource`: a free trial or a meyousocial.com membership),
 * until every step that isn't optional is done or that person hides it. A workspace the operator made never had a
 * sign-up, so it never shows there.
 */

export type FirstDayFacts = {
  /** "app" (Publisher's own trial) | "website" (a membership) | null (made by the operator). */
  signupSource: string | null;
  /** The company description has words in it (Brand → Company). */
  described: boolean;
  /** Connected social accounts. */
  accounts: number;
  /** Posting times on the schedule. */
  slots: number;
  /** A person has written a post, whatever became of it. */
  posts: number;
  /** A WordPress site is connected. */
  website: boolean;
  /** An AI key of the workspace's own, or one shared with it. */
  ownKey: boolean;
  /** That key is there and can't write: what its company said (lib/llm/provider-health.ts). */
  keyTrouble?: string | null;
  /** Still on the membership's free trial, so the platform's AI is doing the writing. */
  onTrial: boolean;
};

export type FirstDayStep = { id: string; title: string; why: string; done: boolean; optional: boolean; href: string; cta: string };

/** What a person's "Hide this list" stores (ElsieDismissal.key), for them, in this workspace. */
export const FIRST_DAY_KEY = "start:first-day";

export function firstDaySteps(f: FirstDayFacts): FirstDayStep[] {
  const steps: FirstDayStep[] = [
    {
      id: "company", title: "Say what your company does", done: f.described, optional: false, href: "/brand#company", cta: "Open Brand",
      why: "Everything Publisher writes for you starts from this. Type your website's address there and Publisher reads it and suggests the words.",
    },
    {
      id: "account", title: "Connect a social account", done: f.accounts > 0, optional: false, href: "/admin/connections", cta: "Connect an account",
      why: "You sign in on the network's own page. Until one is connected, no post can go out.",
    },
    {
      id: "times", title: "Pick your posting times", done: f.slots > 0, optional: false, href: "/setup/schedule", cta: "Open Schedule",
      why: "Posts you add to the queue go out at these times. Set your time zone there too.",
    },
    {
      id: "post", title: "Write your first post", done: f.posts > 0, optional: false, href: "/social/compose", cta: "Write a post",
      why: "Write it yourself or start from a draft. Nothing goes out until you send it or queue it.",
    },
    {
      id: "website", title: "Connect your website", done: f.website, optional: true, href: "/website", cta: "Open Website",
      why: "For articles on a WordPress site. Without one you can still download an article and add it to your site yourself.",
    },
  ];
  // A membership's workspace runs on its own AI key from the first payment (lib/own-key.ts); a trial of Publisher's own never does.
  if (f.signupSource === "website") {
    steps.push({
      id: "key", title: "Add your own AI key", done: f.ownKey && !f.keyTrouble, optional: false, href: "/admin/api-keys", cta: f.keyTrouble ? "Open Keys" : "Add a key",
      why: f.keyTrouble ? `Your key is saved but can't write yet. ${f.keyTrouble}`
        : f.onTrial
        ? "During the free trial Publisher writes on our AI. From your first payment it writes on your own key, so add one before then."
        : "Your membership is paid, so Publisher writes on your own key. Until you add one, nothing new is written.",
    });
  }
  return steps;
}

/** The Inbox conditions that say the same as a step; left out while the list says it (lib/home.ts, lib/social/overview.ts). */
export const SAID_BY_LIST: ReadonlySet<string> = new Set(["no-accounts", "no-slots", "own-ai-key-needed"]);

export type FirstDayView = { hidden: boolean; steps: FirstDayStep[]; done: number; total: number; next: FirstDayStep };

/** The list, or null: not a signed-up workspace, not an admin, or nothing left that matters. `hidden` is this person's own choice. */
export function firstDay(f: FirstDayFacts, who: { admin: boolean; hidden: boolean }): FirstDayView | null {
  if (!who.admin || !f.signupSource) return null;
  const steps = firstDaySteps(f);
  const next = steps.find((s) => !s.done && !s.optional);
  if (!next) return null;
  return { hidden: who.hidden, steps, done: steps.filter((s) => s.done).length, total: steps.length, next };
}
