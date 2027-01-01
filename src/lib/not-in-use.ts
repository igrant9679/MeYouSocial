import type { Role } from "@prisma/client";

/**
 * Not in use yet (2027-01-01): the helpers this workspace has everything for and nobody has switched on, each with what it
 * would do HERE, what it costs and one way in. Read from what the workspace has, never from a press, so a row goes by
 * itself once the helper is in use. Pure; `npm run eval:not-in-use`. The reads are lib/not-in-use-data.ts, the card is
 * components/NotInUse.tsx.
 *
 * ⚠ A row may only say what was counted, and it only points: nothing is switched on, asked or sent from the list.
 */

export type InUseFacts = {
  /** This person's own phones and computers that get alerts. */
  devices: number;
  /** The company's own website, when Publisher knows it ("acme.org"). */
  site: string | null;
  /** What makes us different: entries on Brand. */
  facts: number;
  /** A customer was asked for their story, or one was written down. */
  stories: boolean;
  /** Written rules that count here, its own or shared ones. */
  rules: number;
  /** Posts and articles are read against them. */
  checked: boolean;
  /** Its AI can be asked: not while a membership has no key of its own. */
  ai: boolean;
  /** The engine writes social posts. */
  engineWrites: boolean;
  /** Posts that went out in the last 30 days, and the engine's own ones among them with no link anywhere. */
  sent: number;
  noLink: number;
  /** Networks it posts to where a link can stand, X left out. */
  linkNetworks: number;
  /** Where posts lead was set, on or off: off again is a decision. */
  leads: boolean;
  /** Connected networks that take a longer text, by name; and whether anybody ever chose. */
  longNetworks: string[];
  longer: boolean;
  /** Of the posts sent in the last 30 days, how many name the company or a product, the names that only look like its own, and whether a share was ever chosen. */
  named: number;
  looksOurs: string[];
  shared: boolean;
  /** The team's link was made once. */
  teamLink: boolean;
  /** Ideas waiting for a yes or no, and whether they were ever sorted in one look. */
  ideas: number;
  sorted: boolean;
  /** Somebody once asked for posts from the website's pages. */
  sitePosts: boolean;
  /** AI assistants it may ask, by name: those with a key, and none on a free trial; and whether a buyer's question was ever asked. */
  assistants: string[];
  asked: boolean;
  /** Posts among the best of the last 90 days; and whether any post was ever set to go out again. */
  best: number;
  evergreen: boolean;
  /** Notices and reports can be emailed from here; and whether a report was ever scheduled, a deleted one included. */
  mail: boolean;
  reports: number;
};

export type Unused = { id: string; title: string; why: string; cost: string; href: string; cta: string; /** Who can switch it on. */ who: Role };

const RANK: Record<Role, number> = { VIEWER: 0, EDITOR: 1, ADMIN: 2 };
const names = (l: string[]) => new Intl.ListFormat("en").format(l);
const either = (l: string[]) => new Intl.ListFormat("en", { type: "disjunction" }).format(l);
const AI = "Uses a little AI credit.";
const FREE = "Costs nothing.";

/** From this many on, a list is worth sorting in one go, and a team has something to pass on. */
export const ENOUGH = { ideas: 8, sent: 3, best: 2, mix: 5 } as const;

/** What isn't in use, the one worth most first: what the writing rests on, then what every post gains, then the rest. */
export function unusedHere(f: InUseFacts): Unused[] {
  const rows: (Unused | false)[] = [
    f.facts === 0 && {
      id: "facts", who: "ADMIN", title: "Give the writing your real figures", href: "/brand#different", cta: "Open Brand", cost: FREE,
      why: `Brand lists nothing that makes you different, so articles and posts have no figure of yours to use.${f.site ? ` Publisher can look for them on ${f.site}; you pick what is true.` : ""}`,
    },
    !f.stories && f.sent > 0 && {
      id: "stories", who: "ADMIN", title: "Let your customers say it", href: "/brand/stories", cta: "Ask a customer", cost: FREE,
      why: "Publisher never makes up a customer's story, and none is written down here, so your articles and posts have none to tell. Send a customer a link with four questions and read the answer before anything uses it.",
    },
    f.rules === 0 && {
      id: "rules", who: "ADMIN", title: "Write down what must never be said", href: "/blog/brand?show=kit", cta: "Write your rules", cost: f.checked ? AI : FREE,
      why: `Words to avoid, claims not to make. ${f.checked ? "Posts and articles are then read against your rules, and one that breaks them waits for you." : "The AI is then told to keep to them in all it writes."}`,
    },
    f.engineWrites && !f.leads && !!f.site && f.noLink > 0 && f.linkNetworks > 0 && {
      id: "leads", who: "ADMIN", title: "Lead readers to your website", href: "/setup/automation/posts#posts-lead-to", cta: "Choose the pages", cost: "Costs nothing; X charges for links, so it is left out unless you tick it.",
      why: `${f.noLink === 1 ? "One of the engine's posts" : `${f.noLink} of the engine's posts`} in the last 30 days had no link at all. Name a page for each Topic and new posts lead there, except on Instagram, where links don't work.`,
    },
    // Two posts in three or more: less than that is a feed somebody already balances.
    f.engineWrites && !f.shared && f.sent >= ENOUGH.mix && f.named * 3 >= f.sent * 2 && {
      id: "about", who: "ADMIN", title: "Post for your readers too, not only about you", href: "/setup/automation/posts#about-you", cta: "Set the share", cost: "Costs nothing extra, or now and then one more AI call.",
      why: `${f.named === f.sent ? "All" : `${f.named} of the`} ${f.sent} posts of the last 30 days name ${f.looksOurs.length ? `your company or ${either(f.looksOurs)}` : "your company or a product"}. Choose how often the engine's posts are about you, and the ones between give readers something to use.`,
    },
    f.devices === 0 && {
      id: "alerts", who: "VIEWER", title: "Hear about it on your phone", href: "/notifications#alerts", cta: "Turn on alerts", cost: FREE,
      why: "A message from a customer or a post that failed reaches you at once, also with Publisher closed. Turn it on from the phone or computer that should get them.",
    },
    f.ai && f.ideas >= ENOUGH.ideas && !f.sorted && {
      id: "sort", who: "EDITOR", title: `Sort ${f.ideas} waiting ideas in one look`, href: "/ideas/review/all", cta: "Open the list", cost: AI,
      why: "Publisher suggests a yes or a no for each, with its reason. You change what you like and decide them all with one press.",
    },
    f.ai && !!f.site && !f.sitePosts && (f.engineWrites || f.sent > 0) && {
      id: "website", who: "EDITOR", title: "Make posts from your own website", href: "/ideas/website", cta: "Pick pages", cost: AI,
      why: `Nobody has made posts from the pages of ${f.site} yet. Tick a few, and Publisher suggests posts from what they say, each with the sentence it rests on and a link to its page.`,
    },
    f.assistants.length > 0 && !f.asked && {
      id: "answers", who: "EDITOR", title: "See whether AI assistants name you", href: "/measure/ai-answers", cta: "Open AI answers", cost: "Each answer costs a few cents on your AI account.",
      why: `Ask ${either(f.assistants)} what your buyers ask, and see who is named and which websites were read.`,
    },
    f.sent >= ENOUGH.sent && !f.teamLink && {
      id: "team", who: "ADMIN", title: "Let your colleagues pass your posts on", href: "/social/team", cta: "Open Team sharing", cost: FREE,
      why: `${f.sent} posts went out in the last 30 days. One link shows your people the newest ones with a way to like and share each, without an account.`,
    },
    f.ai && f.engineWrites && f.longNetworks.length > 0 && !f.longer && {
      id: "longer", who: "ADMIN", title: `Write longer posts for ${names(f.longNetworks)}`, href: "/setup/automation/posts#longer-posts", cta: "Choose the networks", cost: "One or two more AI calls a post.",
      why: "The engine writes one short text that fits every network. Where people read more, it can write a fuller one from the same facts.",
    },
    f.best >= ENOUGH.best && !f.evergreen && {
      id: "evergreen", who: "EDITOR", title: "Send your best posts out again", href: "/social/sent?type=top", cta: "See the best posts", cost: FREE,
      why: `${f.best} posts did best in the last 90 days. Make one evergreen in its ⋯ menu and, with Evergreen auto-fill on under Automation, it goes out again in a free slot weeks later.`,
    },
    f.mail && f.sent > 0 && f.reports === 0 && {
      id: "reports", who: "ADMIN", title: "Get a report by email", href: "/reports", cta: "Open Reports", cost: FREE,
      why: "Any report can go to you and your team every week or month by itself. Open one and press Email this report on a schedule.",
    },
  ];
  return rows.filter((r): r is Unused => r !== false);
}

const PREFIX = "start:unused-";
/** What "Not for us" stores for this person (ElsieDismissal.key). `start:` keeps it out of Elsie's own "Show them again". */
export const unusedKey = (id: string): string => PREFIX + id;
export const UNUSED_KEY = /^start:unused-[a-z]{1,20}$/;
export const UNUSED_PREFIX = PREFIX;

export type UnusedView = { rows: Unused[]; /** Put away by this person, and still not in use. */ hidden: number };

/** What this person sees: only what their role can switch on, less what they put away. */
export function unusedFor(f: InUseFacts, role: Role, putAway: ReadonlySet<string>): UnusedView {
  const mine = unusedHere(f).filter((r) => RANK[role] >= RANK[r.who]);
  const rows = mine.filter((r) => !putAway.has(unusedKey(r.id)));
  return { rows, hidden: mine.length - rows.length };
}

/** The whole list: on the Inbox's last tab. */
export const NOT_IN_USE_AT = "/inbox?view=status#not-in-use";
