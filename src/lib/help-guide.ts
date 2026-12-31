// The owner's guide (2026-12-07, the owner's "Build Help", from "The owner's guide" mock-up): nine parts, one on
// screen at a time, each routine step with a button to its page. The words live here, not in the page, so
// scripts/check-routes.mts can check every button's address and scripts/help-search-eval.mts the shape; the page
// (src/app/(app)/help/guide/page.tsx) only draws them. It describes the app AS IT IS: when the app changes
// behaviour, change this (and lib/assistant/knowledge.ts) in the same commit.

export type GuideBlock =
  | { kind: "p"; text: string }
  /** A short titled paragraph, set apart. */
  | { kind: "sub"; title: string; text: string }
  /** A numbered step: a button to its page, or Ask Elsie with words put in her box. */
  | { kind: "step"; title: string; text: string; link?: { label: string; href: string }; ask?: string }
  /** Folded until opened: the repeatable processes, and what to check when something looks wrong. */
  | { kind: "fold"; title: string; text: string };

export type GuidePart = {
  /** In the address: /help/guide?part=daily. */
  slug: string;
  title: string;
  /** How long the routine takes, in minutes, for the parts that are a routine. */
  minutes?: number;
  lede?: string;
  blocks: GuideBlock[];
};

const p = (text: string): GuideBlock => ({ kind: "p", text });
const sub = (title: string, text: string): GuideBlock => ({ kind: "sub", title, text });
const step = (title: string, text: string, label?: string, href?: string): GuideBlock =>
  label && href ? { kind: "step", title, text, link: { label, href } } : { kind: "step", title, text };
const ask = (title: string, text: string, words: string): GuideBlock => ({ kind: "step", title, text, ask: words });
const fold = (title: string, text: string): GuideBlock => ({ kind: "fold", title, text });

export const GUIDE_PARTS: GuidePart[] = [
  {
    slug: "what-it-is",
    title: "What this app is",
    blocks: [
      p("Publisher is a content engine that runs mostly by itself. It finds what is worth saying, drafts articles and social posts with their pictures and search details, checks its own work, publishes what passes on the days you set, and brings the results back."),
      p("Your job is decisions, not production: approving, answering, adjusting, now and then steering. The rail reads Research, Ideas, Articles, Social posts, Video, Measure. The Inbox sits above them with exactly what waits on you; Settings, Channels and Brand sit below, for admins."),
      sub("The engine works while you don’t", "Every 30 minutes a sweep finds ideas, drafts the approved ones, looks at every picture, sources every flagged claim, publishes on the publish day, queues social posts and brings results back, inside the limits you set. What it can’t fix waits at a gate for you."),
      sub("Silence means all clear", "If something urgent waits, admins get one morning email listing it. A quiet morning sends nothing, so the emails that do arrive mean something. No email and an empty Inbox means there is genuinely nothing to do."),
    ],
  },
  {
    slug: "stages",
    title: "The Inbox and the stages",
    lede: "One screen each. A red count on a tab means a person must act; a grey one is news.",
    blocks: [
      step("Inbox", "Everything waiting on a person, oldest first, one item open at a time with its one main button. Reviewing happens here; there is no separate Review stage.", "Open Inbox", "/inbox"),
      step("Research", "One search over what is already stored: competitor videos that beat their own average, saved sources and bookmarks. Make an idea turns a result into an article, video or social idea.", "Open Research", "/research"),
      step("Ideas", "One board for article, video and social ideas, in each Topic’s lane. Only approved ideas are drafted, and approving is your act.", "Open Ideas", "/ideas"),
      step("Articles", "What is being written, what waits at final approval and when it goes, and what went live. With no WordPress, Download HTML and Mark as published are on the row.", "Open Articles", "/publish"),
      step("Social posts", "The accounts, the queue in your time zone, what was sent, and Engage: comments, messages and reviews.", "Open Social posts", "/distribute"),
      step("Video", "Scripts being written and videos being made. On the rail only when the workspace has a video channel and the video studio is shown.", "Open Video", "/studio"),
      step("Measure", "Measured numbers only. A dash means not measured yet, never zero.", "Open Measure", "/measure"),
    ],
  },
  {
    slug: "asking",
    title: "Asking instead of hunting",
    blocks: [
      p("Elsie (top right, or Ctrl + /) opens beside whatever page you are on. She can do nearly everything you can do here: find and approve ideas, draft, queue and publish, read the numbers, change the settings. She knows this guide and every Help answer."),
      p("Lost? Ask her “what should I do next?” She reads the Inbox, the work in progress, the connections and the settings, puts the moves in order and offers to do each one."),
      sub("She asks before anything goes out", "Publishing, sending, approving, a setting, an invitation: each is proposed first and runs only on your yes. She can’t enter keys or passwords, delete a workspace or an account, or send email."),
      ask("Try it", "Elsie opens with the question in her box; you send it.", "What should I do next?"),
    ],
  },
  {
    slug: "setting-up",
    title: "Setting a workspace up, once",
    minutes: 60,
    lede: "In order: each step makes the next one work. A workspace is one company, and nothing in it is seen by another.",
    blocks: [
      step("Give it a brain", "Paste an AI key and pick the model that writes. Without one the app writes placeholder text instead of failing.", "Settings → Keys", "/admin/api-keys"),
      step("Connect where it publishes", "Social accounts, a mailbox for invitations and the morning email, and your website.", "Settings → Connections", "/setup/connections"),
      step("Say who the company is", "Colours and logo, what the company does, what makes it different, its products and its documents. Everything that writes reads this first.", "Open Brand", "/brand"),
      step("Set the clock", "Your time zone and the posting slots the queue sends at.", "Settings → Schedule", "/setup/schedule"),
      step("Decide how much runs by itself", "Articles a week and the publish day, social posts a week, and whether posts wait for an admin’s approval. Start low; raise it once you trust what arrives.", "Open Settings", "/setup"),
      step("Wire up measurement", "Search Console and Google Analytics. Until then Measure shows dashes.", "Settings → Analytics", "/admin/analytics"),
      step("Invite the team", "Editors write and propose; admins approve, publish and change settings.", "Settings → People", "/setup/people"),
    ],
  },
  {
    slug: "daily",
    title: "Daily",
    minutes: 5,
    lede: "Most days this is one email, or one page. A check, not a shift.",
    blocks: [
      step("Read the morning email, if one came", "It lists exactly what needs you. No email means nothing urgent."),
      step("Clear the Inbox", "Work the Needs you list, oldest first, until it is empty. Each item’s main button does the usual thing.", "Open Inbox", "/inbox"),
      step("Answer comments and messages", "Facebook and Instagram take a reply to a message only within 24 hours of it.", "Open Engage", "/social/engage"),
      ask("Not sure what is next?", "Ask Elsie “what should I do next?”", "What should I do next?"),
    ],
  },
  {
    slug: "weekly",
    title: "Weekly",
    minutes: 30,
    lede: "The day before the publish day. This is where you steer the next seven days.",
    blocks: [
      step("Approve ideas", "Approve the ones worth writing and reject the rest. Keep three to five approved: with none, nothing new is drafted, whatever the settings say.", "Open Ideas", "/ideas"),
      step("Read what arrived", "Each article comes with its pictures and search details. Under its text, Improve it asks what only you can answer.", "Open Articles", "/publish"),
      step("Approve and queue social posts", "An approved post that is never queued never sends, unless Queue on approval is on.", "Open Social posts", "/distribute"),
      step("Check this week’s article", "It should be at final approval. Without WordPress, download its HTML, add it to the site and mark it published.", "Open Articles", "/publish"),
      step("See how each network did", "The best time to post appears once enough posts are measured.", "Open Measure", "/measure"),
    ],
  },
  {
    slug: "monthly",
    title: "Monthly",
    minutes: 60,
    lede: "Looks back to adjust the machine, not single posts.",
    blocks: [
      step("Decide what to do more of", "What ranked, what got clicked, which networks earned their place.", "Open Measure", "/measure"),
      step("Tell the writing what changed", "Put away Topics that ran dry, add what the numbers say works, and adjust the tone.", "Open Brand", "/brand"),
      step("Raise or lower the targets", "Raise them if review has been easy; lower anything you can’t honestly review.", "Open Settings", "/setup"),
      step("Check the connections and the people", "Accounts close to needing a reconnect, key billing, analytics, anyone who joined or left.", "Settings → Connections", "/setup/connections"),
      step("Tidy old articles", "Act on the rewrite, merge and retire suggestions.", "Articles → Audit", "/blog/audit"),
    ],
  },
  {
    slug: "processes",
    title: "Repeatable processes",
    lede: "The same few sequences, every time. Each ends at a gate you can see.",
    blocks: [
      fold("An article, from idea to live", "Approve the idea → the sweep drafts it → it fills the search details, makes pictures and sources claims → the Inbox shows what it couldn’t fix → you answer, verify or approve → final approval → the publish day, or Publish now → Articles shows the live link → social posts follow."),
      fold("Moving a held article on", "Inbox → the held article → a reason, if you like → Override and move it on. Who, when and why are written on the article and in the audit log, and it moves to final approval at once."),
      fold("A picture that needs your eye", "Inbox → the picture → Approve it, or pick or upload another in the article. It has already been tried up to three times."),
      fold("A claim with no source", "Inbox → the claim → Verify it with a link that really supports the sentence, or press Nobody can back this up to take it out of the article."),
      fold("Publishing without WordPress", "Inbox → For your website → Download the article → add it to the site → Mark as published, with the live link. Someone else runs the site? Send them a link from the same place."),
      fold("From a competitor’s video to an idea", "Research → Intel → add a channel by @handle or a keyword → bookmark the keepers → Make an idea."),
      fold("Running the engine by hand", "Settings → Automation → Run cycle now, then watch Articles and the Inbox. A sweep with nothing to do is silent on purpose."),
    ],
  },
  {
    slug: "when-wrong",
    title: "When something looks wrong",
    blocks: [
      fold("The writing reads generic, or says “mock”", "This workspace has no working AI key. Settings → Keys, and pick a model that key can use."),
      fold("Nothing is being drafted", "No idea is approved, the weekly target is reached, drafting is set to wait for you, or everything is paused. Settings says which."),
      fold("An article is held with nothing to act on", "Its Inbox item names the check that failed. A flagged claim needs a search key to be sourced: give it one sweep, then verify or remove the sentence yourself."),
      fold("At final approval, but it never publishes", "It is not the publish day yet, there is no WordPress (download the HTML and mark it published), or publishing waits for you."),
      fold("Social posts never send", "No posting slots or time zone, a post waiting for approval, approved but never queued, or an account that needs reconnecting."),
      fold("Measure shows dashes", "Analytics isn’t connected, or Search Console hasn’t been given access. Settings → Analytics checks it live and says which."),
      fold("A button does nothing after an update", "The tab was open across an update. Reload the page."),
    ],
  },
];

/** The part an address names; the first part for anything else. */
export function guidePartIndex(slug: string | null | undefined): number {
  const i = GUIDE_PARTS.findIndex((x) => x.slug === slug);
  return i >= 0 ? i : 0;
}

/** The address of a part: the first part is plain /help/guide. */
export function guideHref(index: number): string {
  const part = GUIDE_PARTS[index];
  return !part || index === 0 ? "/help/guide" : `/help/guide?part=${part.slug}`;
}

/** "5 min", "30 min", "1 hr" — beside a part's title in the list. */
export function shortTime(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60} hr`;
  return `${minutes} min`;
}

/** "about 5 minutes", "about an hour", "about 2 hours". */
export function longTime(minutes: number): string {
  if (minutes === 60) return "about an hour";
  if (minutes > 60 && minutes % 60 === 0) return `about ${minutes / 60} hours`;
  return `about ${minutes} minute${minutes === 1 ? "" : "s"}`;
}

/** "Part 5 of 9 · about 5 minutes" above the part's title. */
export function partOfLine(index: number): string {
  const part = GUIDE_PARTS[index];
  const time = part?.minutes ? ` · ${longTime(part.minutes)}` : "";
  return `Part ${index + 1} of ${GUIDE_PARTS.length}${time}`;
}

/** Every button's address, for scripts/check-routes.mts. */
export function guideLinks(): string[] {
  return GUIDE_PARTS.flatMap((x) => x.blocks.flatMap((b) => (b.kind === "step" && b.link ? [b.link.href] : [])));
}
