/**
 * What changed that people can see (2026-11-22, the owner's "Yes, build it" to a
 * "What's new" note).
 *
 * ONE list, read by three places so they can never disagree:
 *   - the Inbox's "What's new" card (components/WhatsNew.tsx): the entries of the last
 *     SHOW_DAYS days that this person hasn't dismissed, that their role can open, and
 *     that happened after they joined the workspace — a newcomer is never told about
 *     a rename of something they never saw;
 *   - the Help's "What's new" category (lib/help.ts), every entry, links checked at
 *     build by scripts/check-routes.mts like every Help link;
 *   - Elsie's "What changed recently" topic (lib/assistant/knowledge.ts), so "what's
 *     new?" gets this list, not a guess.
 *
 * ⚠ A change people will notice adds its entry here IN THE SAME COMMIT — newest first,
 * `date` the day it went live, `id` never reused. The text is checked by
 * scripts/check-retired-names.mts like all copy. Plain data: no server imports, the
 * Help ships it to the browser.
 */

export type WhatsNewEntry = {
  /** Stable and unique; what a dismissal stores ("new:<id>"). */
  id: string;
  /** YYYY-MM-DD, the day it went live. */
  date: string;
  title: string;
  /** One or two plain sentences: what is different and where. */
  body: string;
  /** Where to see it, if there is one place. */
  href?: string;
  cta?: string;
  /** Only an admin can use it. */
  admin?: true;
};

/** How long an entry stays on the Inbox card. The Help keeps every entry. */
export const SHOW_DAYS = 30;

/** Most entries the Inbox card lists at once; the rest are in the Help. */
export const CARD_MAX = 5;

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    id: "2026-12-29-own-ai-key",
    date: "2026-12-29",
    title: "Paid memberships run on their own AI key",
    body: "If your workspace came with a meyousocial.com membership, it uses your own AI key from the first payment on. Add one under Settings → Keys to keep writing. Publishing and scheduled posts carry on either way. Other workspaces work as before.",
    href: "/admin/api-keys",
    cta: "Open Keys",
    admin: true,
  },
  {
    id: "2026-12-28-followers",
    date: "2026-12-28",
    title: "See your followers grow",
    body: "Measure now shows how many followers your accounts have and how that changed over the period, with a chart. Social performance lists each account, and the Social distribution report has the same, so clients who read it see it too.",
    href: "/measure?show=followers",
    cta: "Open Followers",
  },
  {
    id: "2026-12-27-client-pages",
    date: "2026-12-27",
    title: "One page for each client",
    body: "Give a client one link that stays the same. It opens a page with every post and article you've sent for their approval, and the reports you let them read. Scheduled reports can now be emailed to a client who has no account, too.",
    href: "/setup/clients",
    cta: "Open Clients",
    admin: true,
  },
  {
    id: "2026-12-27-reports-in-words",
    date: "2026-12-27",
    title: "Shared reports show every section",
    body: "A report opened from a link, its PDF and its scheduled email now give every section in words and numbers. Nine kinds, such as social posts by network and Topics, used to say to look in the app. Links already shared show them too.",
    href: "/reports",
    cta: "Open Reports",
    admin: true,
  },
  {
    id: "2026-12-27-client-versions",
    date: "2026-12-27",
    title: "Clients see what each network will get",
    body: "When a post has its own text, files, title or first comment for a network, the page a client opens from Ask a client now shows every version, under the accounts it goes to.",
    href: "/social/approvals",
    cta: "Open Approvals",
    admin: true,
  },
  {
    id: "2026-12-27-client-video",
    date: "2026-12-27",
    title: "Clients see a post's video before they approve it",
    body: "The page a client opens from Ask a client now plays the post's video, and says when a video goes to one network only.",
    href: "/social/approvals",
    cta: "Open Approvals",
    admin: true,
  },
  {
    id: "2026-12-26-trial-reel",
    date: "2026-12-26",
    title: "Trial reels on Instagram",
    body: "Try a video on people who don't follow you before your followers see it. Attach one video, tick Trial reel on the Instagram card in Compose, and pick who shares it with your followers: you, or Instagram if it does well.",
    href: "/social/compose",
    cta: "Open Compose",
  },
  {
    id: "2026-12-26-other-tools",
    date: "2026-12-26",
    title: "Tell Zapier, Make or your own system what went out",
    body: "Settings → Other tools sends a signed notice to an address of yours when an article or a social post goes out or fails. Programs with an API token can now also list articles, read one, and start a draft that waits for a person.",
    href: "/admin/other-tools",
    cta: "Open Other tools",
    admin: true,
  },
  {
    id: "2026-12-26-more-seo-plugins",
    date: "2026-12-26",
    title: "Search fields reach Rank Math, SEOPress and All in One SEO",
    body: "Articles now carry their SEO title, description, keyword and share card into these three WordPress plugins, as they already do for Yoast SEO and Squirrly. Choose yours on Articles → Website, under How articles land.",
    href: "/website?open=landing",
    cta: "Choose the plugin",
    admin: true,
  },
  {
    id: "2026-12-26-find-source",
    date: "2026-12-26",
    title: "Find a source for a claim",
    body: "A claim that needs a source now has a Find a source button, in the Inbox and on the article's Review. It searches the web, reads the pages, and shows the ones that back the claim with the exact words that do. You pick one, and it is linked after the sentence.",
    href: "/inbox",
    cta: "Open the Inbox",
  },
  {
    id: "2026-12-26-brand-check",
    date: "2026-12-26",
    title: "Posts are checked against your brand rules",
    body: "Every social post is read against the rules you wrote under Tone guardrails before it goes out. One that breaks a rule waits on Approvals and shows the rule and the words. Fix the words and it goes back to its time by itself, or an admin approves it as it is. With no rules written, nothing is checked.",
    href: "/blog/brand?show=kit",
    cta: "Write your rules",
  },
  {
    id: "2026-12-25-full-post",
    date: "2026-12-25",
    title: "Threads, titles, boards and YouTube comments",
    body: "In Compose, a long post can go out as a thread on X, Threads and Bluesky, and each network's card has its own fields: a YouTube title, a Pinterest board, title and link, a title for a Facebook Reel. Engage reads YouTube comments, and you can answer one comment under it. A script's promotion posts open in Compose, and its blog version becomes an article.",
    href: "/social/compose",
    cta: "Open Compose",
  },
  {
    id: "2026-12-21-serpapi",
    date: "2026-12-21",
    title: "Questions people ask, from SerpApi",
    body: "A SerpApi key now gives the questions Google lists for a keyword, with or without a DataForSEO key; when both are set, SerpApi is asked. It has a free plan. It doesn't give keyword difficulty or search volume: those still need DataForSEO, or Keywords Everywhere for volume.",
    href: "/admin/api-keys#key-serpapi",
    cta: "Add a SerpApi key",
    admin: true,
  },
  {
    id: "2026-12-20-what-to-write",
    date: "2026-12-20",
    title: "Keyword difficulty and the questions people ask",
    body: "With a DataForSEO key, Keywords shows how hard each keyword is to reach page one for, and idea scores favour the ones your site can win. Under a keyword, \"Questions people ask\" fetches the questions Google lists for it: make any of them an idea, and an article with that focus keyword is outlined to answer the ones that fit. Lookups cost a little at DataForSEO and stop at a monthly cap an admin sets.",
    href: "/blog/keywords",
    cta: "Open Keywords",
  },
  {
    id: "2026-12-19-get-found",
    date: "2026-12-19",
    title: "Checks that your articles can be found",
    body: "Every week Publisher reads each live article's title and description as Google sees them and asks Google whether it's indexed. Measure says how many are in Google, and Keywords lists the searches you're nearly winning, each with one next step. The Inbox tells you when a page shows Google the wrong title, when an article isn't indexed after two weeks, or when GA4 measures another site.",
    href: "/blog/keywords#nearly",
    cta: "Open Keywords",
  },
  {
    id: "2026-12-18-kept-posts",
    date: "2026-12-18",
    title: "Your post is kept when you switch tabs",
    body: "Compose and the post editor keep what you're writing: go to Queue or Sent and come back, and it's there as you left it, with Discard it if you'd rather start again. Moving between sections no longer flashes a blank page, and editing a post from Queue shows under Queue.",
    href: "/social/compose",
    cta: "Open Compose",
  },
  {
    id: "2026-12-18-publishing-hours",
    date: "2026-12-18",
    title: "Articles publish inside working hours",
    body: "Where articles publish by themselves, the engine now publishes only inside the publishing hours — 08:00 to 17:00 in your posting time zone until an admin picks others. Outside them an approved article waits, and the Articles overview says until when. An article a person gave a time keeps that time.",
    href: "/setup/automation",
    cta: "Open Automation",
    admin: true,
  },
  {
    id: "2026-12-18-second-writer",
    date: "2026-12-18",
    title: "A second writer when a model is refused",
    body: "Settings → Workspace can name a second model. When the first is refused — out of credits, over its limit, a key it rejects — the same request goes to the second, on this workspace's own keys only. The Inbox still says the first one refused, and why.",
    href: "/admin/settings#second-writer",
    cta: "Open Workspace",
    admin: true,
  },
  {
    id: "2026-12-18-made-with-ai",
    date: "2026-12-18",
    title: "The Made with AI label",
    body: "Posts the engine, Elsie, Caption Studio or an AI app wrote now carry each network's own AI label where Zernio passes one: YouTube, Instagram, Pinterest, Facebook and TikTok videos, and X posts with a picture. An admin can turn it off or label every post under Settings → Automation.",
    href: "/setup/automation",
    cta: "Open Automation",
    admin: true,
  },
  {
    id: "2026-12-18-client-approves-article",
    date: "2026-12-18",
    title: "A client can approve an article",
    body: "At final approval, an article's Going out group has Ask a client: a link your client opens without an account to read the article as it will look on your site, then Approve or Send back with a note. The engine waits for their answer.",
    href: "/publish",
    cta: "Open Articles",
    admin: true,
  },
  {
    id: "2026-12-18-slack-telegram",
    date: "2026-12-18",
    title: "Notices in Slack and Telegram",
    body: "Settings → Slack & Telegram sends this workspace's notices to a Slack channel or a Telegram chat: what needs someone, what was published, sends that failed and a weekly summary — you pick which.",
    href: "/admin/notices",
    cta: "Open Slack & Telegram",
    admin: true,
  },
  {
    id: "2026-12-18-notice-emails-mark-read",
    date: "2026-12-18",
    title: "Opening a notice email marks it read",
    body: "A notice email now opens through the bell: the notice is marked read and you land in the right workspace.",
  },
  {
    id: "2026-12-17-what-articles-led-to",
    date: "2026-12-17",
    title: "What your articles led to",
    body: "Where GA4 is connected, Measure has a fifth figure, Key events: the sign-ups, forms and sales GA4 counts in visits that began on an article. Each article's Results group shows what its visits led to, how often Google's AI answers showed it, and the visits ChatGPT, Perplexity, Gemini or Copilot sent.",
    href: "/measure",
    cta: "Open Measure",
  },
  {
    id: "2026-12-17-keywords-week-by-week",
    date: "2026-12-17",
    title: "Keywords week by week",
    body: "Each keyword's place in Google is now kept once a week. Keywords has a Week column, Measure lists the keywords that moved, and the Inbox tells you when one falls off page one. Search volumes now refresh by themselves once a month.",
    href: "/blog/keywords",
    cta: "Open Keywords",
  },
  {
    id: "2026-12-17-audit-search-numbers",
    date: "2026-12-17",
    title: "The content audit has every page's search numbers",
    body: "Articles → Audit now gives each page its Search Console position, clicks and impressions over 28 days, including pages that weren't published from Publisher.",
    href: "/blog/audit",
    cta: "Open Audit",
  },
  {
    id: "2026-12-16-producer-pictures",
    date: "2026-12-16",
    title: "Quote cards and carousels from Producer Studio",
    body: "Producer Studio can now send pictures as well as videos: a quote card or a carousel from a video, in each network's size (portrait for Instagram, Facebook and Threads, square for LinkedIn, wide for X and Bluesky). They arrive as a post waiting for approval, like its videos, and Producer shows what is coming up in your queue.",
    href: "/social/approvals",
    cta: "Open Approvals",
  },
  {
    id: "2026-12-14-producer-results",
    date: "2026-12-14",
    title: "Producer Studio sees how its videos did",
    body: "A video sent here from Producer Studio now shows its views, likes and comments there too, once it is approved and posted. Nothing to set up: the token Producer already uses is enough, and it can ask only about the videos it sent.",
    href: "/social/performance",
    cta: "See results",
  },
  {
    id: "2026-12-14-menu-matches-inbox",
    date: "2026-12-14",
    title: "The workspace menu counts what the Inbox counts",
    body: "If you work in more than one workspace, the \"need you\" number beside each one in the menu at the top is now the number its Inbox shows. It used to add the content audit's findings and unread replies, so it could say 31 where the Inbox said 4.",
  },
  {
    id: "2026-12-14-visible-fields",
    date: "2026-12-14",
    title: "Boxes you type in are easy to see",
    body: "In light mode many text boxes and dropdowns had no outline, so it was hard to tell where to type — most of all on an article's settings, Tone & motifs, an expert's questions and the posting schedule. Every one has an outline now, and Choose file looks like a button.",
  },
  {
    id: "2026-12-14-held-says-why",
    date: "2026-12-14",
    title: "An approved article that can't go out says why",
    body: "An article with a [NEEDS SOURCE] marker in its text is never published, even when an admin overrode the checks. Its page, the Inbox and the Articles overview now say so instead of showing a publish day, and it no longer holds up the articles behind it. Give the claim a source, or drop it.",
    href: "/publish",
    cta: "See Articles",
  },
  {
    id: "2026-12-14-knows-the-date",
    date: "2026-12-14",
    title: "Posts and articles are written for the right day",
    body: "The writer is now told today's date and the day a post is likely to go out. A post that still says it is a holiday or an awareness day that isn't on is rewritten once, and not kept if it says so again. Elsie knows the date and time too.",
    href: "/distribute",
    cta: "See Social posts",
  },
  {
    id: "2026-12-12-sign-in-ai-apps",
    date: "2026-12-12",
    title: "ChatGPT can connect to Publisher too",
    body: "AI apps can now sign in instead of taking a token: give ChatGPT, Claude or Claude Code the address in Settings → API tokens, and Publisher asks you which workspace it may work in and whether it may write. The same page lists every app signed in, and signs one out.",
    href: "/admin/api-tokens",
    cta: "Connect an AI app",
    admin: true,
  },
  {
    id: "2026-12-12-connect-ai-apps",
    date: "2026-12-12",
    title: "Claude and other AI apps can work in Publisher",
    body: "Settings → API tokens now has the address and the steps. An AI app can look things up, add ideas and draft articles, posts and scripts; what it makes waits for a person, and it can't approve, publish or send.",
    href: "/admin/api-tokens",
    cta: "Connect an AI app",
    admin: true,
  },
  {
    id: "2026-12-12-variant-once",
    date: "2026-12-12",
    title: "An article's social variant can't be posted twice",
    body: "Each variant in an article's Going out group now follows the post it became: being sent, posted, not posted and why, or may have posted. Post now is offered only when nothing can be out yet, and a retry under Sent shows on the article.",
    href: "/blog",
    cta: "Open All articles",
  },
  {
    id: "2026-12-12-send-says-what-happened",
    date: "2026-12-12",
    title: "Sending a post now tells you what each network answered",
    body: "Post now, Publish now and Retry used to say Published even when a network refused the post. The message now names where it posted, what is still being sent, and what didn't post and why. Messages on an article, a video render, Renders, Captions and RSS feeds also appear once instead of twice.",
    href: "/social/sent",
    cta: "Open Sent",
  },
  {
    id: "2026-12-11-from-producer-studio",
    date: "2026-12-11",
    title: "Videos from Producer Studio arrive as posts waiting for approval",
    body: "Producer Studio can send a finished video here with its words for each network. Publisher fetches the video from Producer, keeps it in Media and makes a social post that always waits for a person on Approvals before it goes anywhere. Connect it with a write token from Settings → API tokens.",
    href: "/social/approvals",
    cta: "Open Approvals",
  },
  {
    id: "2026-12-11-forgot-password-clearer",
    date: "2026-12-11",
    title: "Forgot password? is easier to find on the sign-in page",
    body: "It now sits at the right of the Password label instead of in small grey type at the foot of the card, and a wrong password's message offers Reset your password too. Help has an answer for it: signed out, signed in, and for a teammate.",
    href: "/help?q=password",
    cta: "Read the answer",
  },
  {
    id: "2026-12-11-use-video-in-post",
    date: "2026-12-11",
    title: "Use in a post: a video made here goes straight into a social post",
    body: "A finished render (its page, or ⋯ on Video → Renders) and a finished branded short now have Use in a post. It keeps the video in Media and opens Compose with it attached, so it can go out as a Reel without downloading and uploading it again. A storyboard of several scenes needs Assemble full video first.",
    href: "/videos",
    cta: "Open Renders",
  },
  {
    id: "2026-12-11-intel-uploads-per-week",
    date: "2026-12-11",
    title: "Intel's uploads per week are counted up to the read",
    body: "A channel's uploads a week now count its latest uploads over the time from the oldest of them to when Intel read the channel. Before, a channel that put several videos up seconds apart could show a six-figure pace, and one that had stopped uploading kept the pace of its last burst.",
    href: "/intel",
    cta: "Open Intel",
  },
  {
    id: "2026-12-11-smaller-leftovers",
    date: "2026-12-11",
    title: "Production, Tone & motifs and Settings' pages: one screen each",
    body: "Production's Writer's Room, Film Queue, Edit Bay, Calendar, Tasks, Assets, Swipes and Wiki now open with a line naming the page and at most one filled button; Writer's Room and Film Queue open the project you press beside the list with its one next step. Tone & motifs shows one part at a time by chip. Settings' separate pages share the same head line, each with one filled button.",
    href: "/production/writers-room",
    cta: "Open Writer's Room",
  },
  {
    id: "2026-12-11-measure-tabs",
    date: "2026-12-11",
    title: "Measure's pages: one screen each",
    body: "Reports, Insights, Article analytics, Social performance, YouTube audit, Site audit and By Topic now read the same way: a line with the page's name and at most one filled button, chips that pick what is shown, and the row you press opens beside the list. Insights opens on its recommendations while any is open. Article analytics opens an article to record a day's numbers or protect it from rewrites — and a refused day now says why. The Site audit opens a finding beside the list with the pages that have it.",
    href: "/insights",
    cta: "Open Insights",
  },
  {
    id: "2026-12-11-research-ideas-tabs",
    date: "2026-12-11",
    title: "Intel, Bookmarks, Topics, Keywords and Experts: one screen each",
    body: "Intel is one search line with its filters folded under it, and one list with Videos and Channels chips. Bookmarks opens the one you press beside the list. Topics opens a Topic beside the list to change, discover, archive or merge it, and keeps your place after each. Keywords has one filled button for the next step, the rest under More, a search and chips, and a bar that appears when you tick rows. Experts is one list with an Add an expert button.",
    href: "/ideas/topics",
    cta: "Open Topics",
  },
  {
    id: "2026-12-11-social-more-tabs",
    date: "2026-12-11",
    title: "Social posts' Overview, Captions, Evergreen and RSS: one screen each",
    body: "The Overview puts what needs you first, with one filled button for the first fix, then the next five sends and your accounts. Captions shows a month's special days as rows you Pick or Edit, with Add days holding the holiday library and last year's copy. Evergreen and RSS open the post or feed you press beside the list, and Evergreen says when due posts wait for a free slot, and why.",
    href: "/distribute",
    cta: "Open Social posts",
  },
  {
    id: "2026-12-10-seo-plugin-check",
    date: "2026-12-10",
    title: "Website checks which SEO plugin your site really runs",
    body: "How articles land now says when the SEO plugin chosen isn't the one on your site — then WordPress drops the SEO fields Publisher sends. A site on Squirrly SEO gets a small helper plugin to download and install, so the SEO title, description and share card reach the page.",
    href: "/website?open=landing",
    cta: "Open How articles land",
    admin: true,
  },
  {
    id: "2026-12-10-articles-tabs",
    date: "2026-12-10",
    title: "Articles' Audit, Website and Calendar: one screen each",
    body: "Audit lists the posts that need something done, with chips for each kind; press one and it opens beside the list, where Make a rewrite idea puts it on the Ideas board and opens the next. Website is five folded groups — Connection, How articles land, Internal links, Site pages, Download as HTML — with the last publish beside them. On the Calendar, press an article to see when it goes out and why it might not, and pick its day there or drag it.",
    href: "/blog/audit",
    cta: "Open the Audit",
  },
  {
    id: "2026-12-10-video-tabs",
    date: "2026-12-10",
    title: "Video's tabs: one screen each, one filled button",
    body: "Scripts has a search, a chip per status and one button a row. The script builder shows its ten steps as a row at the top, with Next at the foot. Thumbnails puts the form beside everything made so far. Renders has chips by status and one button a render — Retry, Render now, Watch or Storyboard — with the rest under ⋯. Production's pages are a second row of tabs, and each board card's button moves it to the next stage. A script's spoken length now leaves out headings and stage cues everywhere, so the editor and the outline agree.",
    href: "/studio",
    cta: "Open Video",
  },
  {
    id: "2026-12-10-bigger-tabs",
    date: "2026-12-10",
    title: "Bigger tabs and rail names, and a header on one line",
    body: "The tabs along the top of each page, the Inbox's two tabs and the names in the left rail are now the size of the rest of the page, with more room around them. The header at the very top stays on one line on a laptop or a wider screen: on a narrower window the engine's sentence is cut short (click it for all of it), and Search, Tour and Resume tour show their icons without the words.",
  },
  {
    id: "2026-12-09-video-two-screens",
    date: "2026-12-09",
    title: "Video: the scripts in draft with one next step, and a script on one page",
    body: "The Video overview lists every script in draft — with a Channel picker when you have several — under All, No words yet and Written, each with one button: Open, or Write it. A script opens on its words (on Plan while it has none), with Plan · Script · Shots above them and the outline, the chat and the versions beside them. Find and replace sits in the editor's toolbar; Cut a Short, Track in production, Builder mode and Start over are under More. Old links still open the right place.",
    href: "/studio",
    cta: "Open Video",
  },
  {
    id: "2026-12-09-articles-one-page",
    date: "2026-12-09",
    title: "Articles: an overview that says what to do, and an article on one page",
    body: "The Articles overview leads with one New article button, the four steps as tiles and Needs doing — each article with the one thing to do next. All articles is a board or a list with one toolbar. An article opens on its text, with its checks and eight folded groups beside it (Search, Share cards, Pictures, Writing, Voice, Going out, Review, Results) and one Save at the top; a failing check's Fix takes you to where it is fixed.",
    href: "/publish",
    cta: "Open Articles",
  },
  {
    id: "2026-12-09-new-logo",
    date: "2026-12-09",
    title: "Publisher has a new logo",
    body: "A white P with a square full stop on a coral tile now marks Publisher: in the browser tab, on a phone's home screen, on the front page, and at the top of the menu in every workspace. A workspace's own logo now sits beside its name at the top of the page.",
  },
  {
    id: "2026-12-09-focus-keyword-phrases",
    date: "2026-12-09",
    title: "A focus keyword can hold several phrases",
    body: "Separate phrases with commas in an article's Focus keyword. The check Focus keyword in title or meta title now passes when any one of them is in the title or the meta title, and says which it found. Before, it looked for the whole text, commas and all, so an article with two phrases could never reach final approval.",
    href: "/blog",
    cta: "Open All articles",
  },
  {
    id: "2026-12-09-media-one-screen",
    date: "2026-12-09",
    title: "Media: the library as a grid, a picture opens beside it",
    body: "Media shows your images and videos as a grid with one Add to the library button. Press a picture to open it beside the grid with its name, description, Save, Use in a new post and Delete; tick several and a bar offers Use in a new post. Pictures uploaded in Compose say No name yet instead of their storage address until you name them.",
    href: "/social/media",
    cta: "Open Media",
  },
  {
    id: "2026-12-08-engage-one-screen",
    date: "2026-12-08",
    title: "Engage: one list, the conversation beside it",
    body: "Messages, comments on your posts and reviews are one list, newest first, with chips for each kind, Assigned to me and a Network picker. Press one and it opens beside the list with its reply box; Set aside closes it and folds it at the foot of the list, where Bring back returns it.",
    href: "/social/engage",
    cta: "Open Engage",
  },
  {
    id: "2026-12-08-calendar-one-screen",
    date: "2026-12-08",
    title: "Calendar: press a post to see it beside the month",
    body: "The Calendar's controls are on one line: the month or week, Month · Week · Agenda, Show and Filters. Press a post and it opens beside the grid with Move to, Edit and Post now, and ⋯ for the rest. Drafts with no time sit in one line above the grid, with Queue all.",
    href: "/social/calendar",
    cta: "Open the calendar",
  },
  {
    id: "2026-12-08-approvals-one-screen",
    date: "2026-12-08",
    title: "Approvals: one post open at a time",
    body: "The posts held for review are listed on the left, and one opens beside them, drawn as each network will show it, with Approve, For a time…, Request changes and Ask a client, and its comments under it. Deciding a post opens the next one.",
    href: "/social/approvals",
    cta: "Open Approvals",
  },
  {
    id: "2026-12-08-queue-sent-drafts-one-list",
    date: "2026-12-08",
    title: "Queue, Sent and Drafts: one tidy list",
    body: "The three lists share one layout: search, a chip for each kind with its count, Filters and the order on one line; Queue and Sent grouped by week; each post's actions behind one ⋯ button; the bulk bar only once you tick a post. Drafts now says on each draft why a network would refuse it, with a link to fix it.",
    href: "/social/queue",
    cta: "Open the Queue",
  },
  {
    id: "2026-12-07-relink-keeps-the-voice",
    date: "2026-12-07",
    title: "Link and retrain keeps the voice it replaces",
    body: "Link and retrain now retrains the channel's default voice and keeps the earlier one as a version you can bring back; if it can't train, the voice stays as it was. And a channel that isn't finished is never the channel in use: Scripts and Thumbnails point you to it under Unfinished channels instead.",
    href: "/channels",
    cta: "Open Channels",
  },
  {
    id: "2026-12-07-help-one-search",
    date: "2026-12-07",
    title: "Help: one search, the answer beside it, and the owner's guide a part at a time",
    body: "Help opens on one search over every answer: the best fits come first, and the answer you press opens beside the list, with a link you can copy. Ask Elsie puts your question in her box for you to send, and Elsie's tours can be started from Help. The owner's guide shows one part at a time, each step with a button to its page.",
    href: "/help",
    cta: "Open Help",
  },
  {
    id: "2026-12-07-scripts-told-the-trained-voice",
    date: "2026-12-07",
    title: "Scripts are told the channel's trained voice",
    body: "When a script was outlined, the writer was given the same general settings for every channel, not the description of the voice trained from that channel's videos. Now it is given the description first, in plain words, and the voice picked for a script is the one every step uses. Each channel's page shows exactly what the writer is told.",
    href: "/channels",
    cta: "Open Channels",
  },
  {
    id: "2026-12-07-channels-one-page",
    date: "2026-12-07",
    title: "Channels: one list, and each channel on one page with one Save",
    body: "Channels lists every video channel with how many of the four things its scripts draw on are in place (what it is about, its voice, its audience, its memory) and a button for each one missing. A channel opens as one page of seven groups with one Save changes, beside the exact words the script writer is given, and facts in its memory now reach every script run, not only the outline.",
    href: "/channels",
    cta: "Open Channels",
  },
  {
    id: "2026-12-07-brand-one-page",
    date: "2026-12-07",
    title: "Brand: seven groups, one Save, and what the writer is told",
    body: "Brand is one page of seven groups, each saying what it holds and whether it is in place, with one Save changes button for the whole page. Beside them you see the post picture's frame with your colours and logo, and the exact words an article's writer is given about the company, as you change them.",
    href: "/brand",
    cta: "Open Brand",
  },
  {
    id: "2026-12-06-measure-summary",
    date: "2026-12-06",
    title: "Measure: what worked, and what is slipping, on one page",
    body: "Measure opens on a summary of the period you pick: four figures against the period before, one chart of the figure you press, and a table of your best articles, posts and videos with every slipping article after them. An editor can turn a row into a new idea with More like this, or a slipping article into a refresh idea, without leaving the page.",
    href: "/measure",
    cta: "Open Measure",
  },
  {
    id: "2026-12-06-settings-one-list",
    date: "2026-12-06",
    title: "Settings: one list, each setting with what it is set to now",
    body: "Settings opens on one list of every setting in five groups, each row saying what it is set to now, with a box that finds a setting by any word. A small setting changes where it is: Change shows what the new value will do, Save says what it is now, and Undo puts it back. Needs attention gathers what is wrong now, and Pause everything stops what runs by itself until you resume.",
    href: "/setup",
    cta: "Open Settings",
  },
  {
    id: "2026-12-06-inbox-one-queue",
    date: "2026-12-06",
    title: "Inbox: one list, one item open, one main button",
    body: "The Inbox opens on Needs you: one list of everything waiting on a person, oldest first, with one item open beside it. The open item has one main button, and its words follow the item: Approve for a post, Verify the source for a claim, Approve the image, Save the answer and write for a question, Move to final approval or Open the article for a held article. Not now sets an item aside for a day, 3 days or a week, and Set aside under the chips brings it back. Why it is waiting, beside the item, says the rule that holds it and what happens if it is left. The chips narrow the list to one kind, and the number on the tab counts what waits on you. On a long item the row of buttons stays at the top as you scroll. Keys, when you are not typing: A presses the main button (on a post it asks first: press A again to approve), N opens Not now, J and K go to the next and the previous item. An admin's override of a held article is called Override and move it on now; it is a second button and has no key. The pipeline, coming up, what the engine did and results are on a second tab, How things are, and What's new is one line at the top that opens.",
    href: "/inbox",
    cta: "Open the Inbox",
  },
  {
    id: "2026-12-05-deep-research-report-page",
    date: "2026-12-05",
    title: "Deep research: the report is the page",
    body: "A channel's research page has its own tab now (Research, then Deep research) and opens on the newest report. The question is one line at the top, with what a run reads folded under it. The report fills the page, and the sources it was given sit in a folding column beside it, each with its site and whether it was read in full. In a report written from today on, a [3] in the text is a link: press it and source 3 is marked in the column without losing your place. Under the report are the ideas it suggests, each with a tick. One button, Make ideas from this report, adds the ticked ones to Ideas as discovered, and one the channel already has says Already an idea. Ask again puts a report's question back in the box. Delete asks first. Earlier reports and saved links and files are in the same column. A run that fails says why and keeps your question.",
    href: "/research",
    cta: "Open Research",
  },
  {
    id: "2026-12-05-competitors-table",
    date: "2026-12-05",
    title: "Competitors: one table, and one Track a channel button",
    body: "A channel's Competitors page (Research, then Competitors) is one table now. Each tracked channel shows its subscribers, its uploads a week, its average views, how many of its uploads from the last 30 days beat its own average by 2× or more, its last upload and the Topics its titles match. A box filters the list and there are three orders. One button, Track a channel, opens a search: a name or a topic searches YouTube, and an exact @handle or channel link goes straight to that channel. Tracking a channel now reads its latest uploads at once, so its row is filled in and Research can search its videos. A channel tracked earlier says not read yet until you press Read its uploads on its row. Remove offers Track it again. A dash is a figure nobody measured, never a zero.",
    href: "/research",
    cta: "Open Research",
  },
  {
    id: "2026-12-05-research-search",
    date: "2026-12-05",
    title: "Research: one search, and one Make an idea button",
    body: "Research opens on a search now. Type a few words and it looks through what Publisher already holds for this workspace: videos Intel indexed from the channels you track, videos from other indexed channels, the sources saved in a channel's research library, and your bookmarks. The chips under the box turn each of those places on or off. Before you type, it lists the videos that beat their channel's average by 2× or more, your bookmarks and the saved sources. Press a result and it opens beside the list with its measured figures and one main button, Make an idea, with the title, the format and the Topic under it; the idea lands on the board as discovered and you stay in the search. It does not search YouTube or the web when you type. Intel still does that.",
    href: "/research",
    cta: "Open Research",
  },
  {
    id: "2026-12-05-ideas-review",
    date: "2026-12-05",
    title: "Ideas: review them one at a time",
    body: "Ideas has a Review tab now, and the board a Review button that opens it with the board's search, Topic and format. It shows the ideas waiting for a yes or no one at a time: the list at the left, the idea with Approve, Draft now, Not yet and Reject on top, and beside it what the idea was drawn from. Each press moves to the next idea and can be undone; Not yet only passes an idea over for now. The keys A, D, N, R, U, J and K do the same.",
    href: "/ideas/review",
    cta: "Review ideas",
  },
  {
    id: "2026-12-05-ideas-board-first",
    date: "2026-12-05",
    title: "Ideas: the board first",
    body: "The Ideas page opens on the board now. One line above it holds the search, the Topic, the formats, the order and Board or Table, and two new chips narrow the board: Stalled (approved ideas nothing is making, with the reason) and Duplicates. One New idea button adds an idea, and its arrow holds Discover ideas, Generate 10 video ideas and Import a spreadsheet. Recompute priorities, the spreadsheet downloads and the keyboard shortcuts are under More. Tick an idea and the bar for acting on several appears at the foot of the screen. With more than one video channel, press Video and a chip for each channel appears.",
    href: "/ideas",
    cta: "Open Ideas",
  },
  {
    id: "2026-12-05-work-first-layout",
    date: "2026-12-05",
    title: "A simpler layout: your work first",
    body: "The left rail is narrow now — an icon with its name under it — so every page is wider. Social posts has one row of tabs (Captions, Evergreen and RSS are under More). Compose starts with the message, shows each network's version beside it, and has one send button: it adds to your queue when a slot is free, and its arrow holds Post now, Schedule and Save as draft. An article opens on its text, with its settings below; Video folds the settings you rarely change. Your profile and Sign out are under your initials, top right.",
    href: "/social/compose",
    cta: "Open Compose",
  },
  {
    id: "2026-12-04-ticks-stay",
    date: "2026-12-04",
    title: "Ticked posts stay ticked",
    body: "On Social posts, the posts you tick in Queue, Drafts, Approvals or the Calendar now stay ticked when you switch tabs, edit a post or change page, and the bulk bar says how many are ticked. Editing a post from Queue or Drafts brings you back to that list instead of the Calendar.",
    href: "/social/queue",
    cta: "Open the Queue",
  },
  {
    id: "2026-12-01-site-audit",
    date: "2026-12-01",
    title: "Audit your website like a search engine",
    body: "Measure → Site audit reads up to 200 pages of your site and lists what's broken or costing you rankings — 404s, broken links, missing or duplicate titles and descriptions, canonicals, sitemap and robots.txt — each with how to fix it, plus page speed for your main pages. Each audit is compared with your last one.",
    href: "/measure/site-audit",
    cta: "Open Site audit",
  },
  {
    id: "2026-11-30-platform-mailbox",
    date: "2026-11-30",
    title: "Notification emails reach every workspace",
    body: "One connected mailbox, chosen by the platform operator, can now send every workspace's notices, digest, scheduled reports and invitations, so they arrive even without a mailbox of your own. Settings → Email shows which mailbox sends yours.",
    href: "/admin/email",
    cta: "Open Email",
    admin: true,
  },
  {
    id: "2026-11-28-openrouter",
    date: "2026-11-28",
    title: "Write with hundreds more models through OpenRouter",
    body: "With an OpenRouter key — your own under Settings → Keys, or the platform's shared one — every model picker gains an OpenRouter group, newest Claude Sonnet first and each model with its price. Usage shows what OpenRouter reported each call cost.",
    href: "/admin/api-keys#key-openrouter",
    cta: "Open Keys",
    admin: true,
  },
  {
    id: "2026-11-25-extend-clip",
    date: "2026-11-25",
    title: "Make a video scene longer with Extend",
    body: "On a finished video, a scene's Extend this clip continues it by 4 to 10 seconds, up to 30 seconds in all, with an optional line about what happens next. It shows the seconds and cost first, like Render now.",
    href: "/videos",
    cta: "Open Videos",
    admin: true,
  },
  {
    id: "2026-11-24-google-omni-video",
    date: "2026-11-24",
    title: "AI video now comes from Google's Gemini Omni Flash, the model behind Flow",
    body: "Google retired the Veo models Publisher used. Videos are now made by Gemini Omni Flash: scenes up to 15 seconds, reference images that keep a person or product the same in every scene, and scenes that start or end on a picture you choose.",
    href: "/videos",
    cta: "Open Videos",
  },
  {
    id: "2026-11-24-whole-sentences",
    date: "2026-11-24",
    title: "Posts the app writes never end mid-sentence",
    body: "When a post the app wrote came back too long, its last sentence was cut short to make room for the hashtags. Now it's rewritten shorter, or its closing sentence is left out, and a post that still can't fit isn't saved.",
    href: "/social/queue",
    cta: "Open the queue",
  },
  {
    id: "2026-11-24-frame-own-photos",
    date: "2026-11-24",
    title: "Put your branded frame on your own photos",
    body: "In Compose, a photo you attach or pick from Media now has Add frame: the workspace's headline, logo, @handle and website go on it, and the Headline button changes the words later.",
    href: "/social/compose",
    cta: "Open Compose",
  },
  {
    id: "2026-11-23-ask-zernio",
    date: "2026-11-23",
    title: "A send that got no answer is looked up for you",
    body: "When a send timed out, the post said it may have posted and left you to check each network. Publisher now looks it up in Zernio's own list of posts: if it went out, each network is marked posted with its link, and if it didn't, the post says Retry is safe. It happens by itself within a few hours, or at once with Ask Zernio on the post's page.",
    href: "/social/sent",
    cta: "Open Sent",
  },
  {
    id: "2026-11-23-engine-instagram",
    date: "2026-11-23",
    title: "The app's own posts reach Instagram and Pinterest",
    body: "Posts the app writes by itself, article shares included, now go to Instagram and Pinterest too when a picture is coming, and wait for the picture before they're sent. Before, they skipped those networks.",
    href: "/social/queue",
    cta: "Open the queue",
  },
  {
    id: "2026-11-23-article-share",
    date: "2026-11-23",
    title: "Share new articles on social automatically",
    body: "When an article goes live, Publisher can write a post announcing it, with its link, and draft, queue or post it. Turn it on under Settings → Automation (Share new articles); an article's Distribute tab has Share it now once it's live, and Don't share this one before.",
    href: "/setup/automation",
    cta: "Open Settings → Automation",
    admin: true,
  },
  {
    id: "2026-11-23-post-images",
    date: "2026-11-23",
    title: "Post images: pick a style, add your branding",
    body: "Post pictures can be Editorial, Real people, Illustration, 3D render, Bold graphic or a Mix, and can wear a branded frame with a headline, your logo, @handle and website. Set both under Brand → Post images; Compose can change the style for one image.",
    href: "/brand#post-images",
    cta: "Open Brand",
  },
  {
    id: "2026-11-23-still-sending",
    date: "2026-11-23",
    title: "A post a network is still working on is no longer called failed",
    body: "When a network hasn't finished with a post (Instagram can take a few minutes with a picture), that network now shows as sending and the post waits under Publishing now until the result is in. It used to be marked failed and offered for Retry, which could have posted it twice. Older posts caught by this are checked again and corrected.",
    href: "/social/sent",
    cta: "Open Sent",
  },
  {
    id: "2026-11-23-add-live-link",
    date: "2026-11-23",
    title: "Add the live link to a published article",
    body: "A published article with no web address in Publisher now has Add live link, on the Articles overview and on the article's Distribute tab. Once it's saved, Add link in Compose offers the article and analytics matches its page.",
    href: "/publish",
    cta: "Open Articles",
    admin: true,
  },
  {
    id: "2026-11-22-copy-branding",
    date: "2026-11-22",
    title: "Copy branding from another of your workspaces",
    body: "An admin of two workspaces can give one the other's accent color and logo in one step, as a one-time copy. Keys can already be shared under Settings → Keys; social accounts, website, mailbox and storage never are.",
    href: "/admin/settings",
    cta: "Open Settings → Workspace",
    admin: true,
  },
  {
    id: "2026-11-22-readable-colours",
    date: "2026-11-22",
    title: "Coloured text is easier to read",
    body: "Coloured labels, chips and links were darkened just enough to meet the accessibility standard for small text in light mode, and in dark mode they are now lifted instead of staying dim. A check keeps every colour readable from here on.",
  },
  {
    id: "2026-11-22-engine-hashtags",
    date: "2026-11-22",
    title: "Hashtags on the posts the app writes",
    body: "Posts the app writes by itself now end with hashtags picked the way Compose suggests them: your saved hashtags first, then the Topic's, as many as the networks read well. A post's own page has Preview as posted too.",
    href: "/social/sent",
    cta: "Open Sent",
  },
  {
    id: "2026-11-21-post-preview",
    date: "2026-11-21",
    title: "See a post the way it will look",
    body: "Compose shows each post as it will appear on each network (Preview as posted), suggests hashtags from your brand and the post's Topic, and has Add link for any address or one of your published articles.",
    href: "/social/compose",
    cta: "Open Compose",
  },
  {
    id: "2026-11-19-stages-by-format",
    date: "2026-11-19",
    title: "The stages are named by format",
    body: "The rail reads Articles, Social posts and Video, so each stage says what it is for. The old names Drafts, Publish and Distribute are gone, and every old link still works. Measure's article tabs are Article analytics and Article report.",
    href: "/publish",
    cta: "Open Articles",
  },
  {
    id: "2026-11-19-other-workspace",
    date: "2026-11-19",
    title: "Links into your other workspaces",
    body: "Opening something that belongs to another of your workspaces offers to switch you there, instead of a page saying it can't be found.",
  },
  {
    id: "2026-11-18-one-calendar",
    date: "2026-11-18",
    title: "Posts and articles on one calendar",
    body: "Social posts → Calendar shows posts and articles together, with Show: All, Posts or Articles. An article is marked at the moment it goes out.",
    href: "/social/calendar",
    cta: "Open the calendar",
  },
  {
    id: "2026-11-18-approvals",
    date: "2026-11-18",
    title: "Approvals is a Social posts tab",
    body: "Approving posts sits beside the queue and the calendar, so everything about a social post is in one stage.",
    href: "/social/approvals",
    cta: "Open Approvals",
  },
  {
    id: "2026-11-17-tab-groups",
    date: "2026-11-17",
    title: "Long tab rows are grouped",
    body: "Settings, Social posts and Measure show a first row of groups and a second row with the pages of the group you are in. Every page kept its name and address.",
    href: "/measure",
    cta: "See Measure",
  },
  {
    id: "2026-11-17-model-tiers",
    date: "2026-11-17",
    title: "Pick a model by the kind of job",
    body: "Model tiers let light jobs use a cheaper model and demanding ones your best, while a person's own choice always wins. Off until an admin turns it on.",
    href: "/admin/settings",
    cta: "Open Settings → Workspace",
    admin: true,
  },
  {
    id: "2026-11-17-customer-brief",
    date: "2026-11-17",
    title: "What Elsie knows about your customers",
    body: "Brand shows the customer brief Elsie works from, each line marked as described by a person, an AI draft, or measured.",
    href: "/brand#customers",
    cta: "Open Brand",
  },
  {
    id: "2026-11-16-elsie-pane",
    date: "2026-11-16",
    title: "Elsie can sit beside the page",
    body: "Her pane can stay at the side of any page, and it lists suggestions drawn from your own data. Open it with the Elsie button in the header or Ctrl+/.",
  },
  {
    id: "2026-11-15-key-sharing",
    date: "2026-11-15",
    title: "Share a key between two workspaces",
    body: "An admin of both workspaces can let one use the other's key, without copying it.",
    href: "/admin/api-keys",
    cta: "Open Settings → Keys",
    admin: true,
  },
  {
    id: "2026-11-11-ideas-drawn-from",
    date: "2026-11-11",
    title: "Ideas say what they were drawn from",
    body: "Article, social and video ideas are grounded in what people are discussing right now, and each idea lists the discussions it was drawn from.",
    href: "/ideas",
    cta: "Open Ideas",
  },
];

/**
 * "21 Nov 2026", the app's date style: the same options as `formatDay` in
 * lib/zoned-dates.ts, written out here because that module imports the database
 * (through lib/social/slots) and this list ships to the browser with the Help.
 */
export const whatsNewDay = (e: Pick<WhatsNewEntry, "date">): string =>
  new Date(`${e.date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The key a dismissal stores. */
export const whatsNewKey = (id: string): string => `new:${id}`;

/**
 * The entries one person's Inbox card shows: newer than SHOW_DAYS, dated AFTER the day
 * they joined this workspace, admin-only ones for admins, links their role can open,
 * and not dismissed. Newest first, as the list is.
 */
export function whatsNewFor(opts: {
  now: Date;
  joinedAt: Date;
  admin: boolean;
  canOpen: (href: string) => boolean;
  dismissed: ReadonlySet<string>;
}): WhatsNewEntry[] {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const oldest = day(new Date(opts.now.getTime() - SHOW_DAYS * 86_400_000));
  const joined = day(opts.joinedAt);
  return WHATS_NEW.filter(
    (e) =>
      e.date >= oldest &&
      e.date > joined &&
      (!e.admin || opts.admin) &&
      (!e.href || opts.canOpen(e.href)) &&
      !opts.dismissed.has(whatsNewKey(e.id)),
  );
}
