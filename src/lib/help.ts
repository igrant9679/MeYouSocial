import { railSentence, stageTabsPhrase, stagesAndTabs } from "@/lib/stage-copy";
// Searchable Help / FAQ content.
// Plain data so the UI is purely client-side searchable.
//
// The "Running the loop" category is BUILT FROM the assistant's knowledge
// topics (lib/assistant/knowledge.ts), so the Help Center and the assistant
// answer "how do I…" the same way. Change the topic there; both follow.
import { APP_GUIDE } from "@/lib/assistant/knowledge";
import { SHOW_DAYS, WHATS_NEW, whatsNewDay } from "@/lib/whats-new";

export type FaqEntry = {
  q: string;
  a: string;
  links?: Array<{ label: string; href: string }>;
  tags?: string[];
  /**
   * The topics (ids) it was filed under before. Its id comes from its topic, so a move would break every link to it;
   * listing the old topic keeps those links opening it (lib/help-search.ts readHelpParams).
   */
  movedFrom?: string[];
};

export type FaqCategory = {
  id: string;
  label: string;
  color: string;
  soft: string;
  entries: FaqEntry[];
};

export const HELP_CATEGORIES: FaqCategory[] = [
  {
    id: "getting-started",
    label: "Getting started",
    color: "var(--brand)",
    soft: "var(--brand-soft)",
    entries: [
      {
        q: "I'm brand new — what do I do first?",
        a: "Open **Channels** and press **New channel** (on a wide window the header's **+ Channel** does the same). The onboarding wizard captures your niche, presentation style, optional YouTube link, competitors, and differentiation. When it finishes, voice + audience + 10 starter ideas have all been generated in the background. From there, click any idea → **Write** → you're in the Canvas.",
        links: [{ label: "Create a channel →", href: "/onboarding/channel/new" }],
        tags: ["onboarding", "first time"],
      },
      {
        q: "What does “Run Agent” do, and do I have to sit and watch it?",
        a: "Open a script and press **Run the agent** at the top (**Re-run the agent** once it has words). It queues a background job that works through research → outline → script → QA on its own.\n\nBecause it's a background job, **you can close the tab** — it keeps going server-side, and it survives redeploys. Come back to the script and the run's status is on the page, with **Cancel** while it's in flight and **Re-run the agent** afterwards.\n\nWhen it finishes successfully you also get an **email** (“Your script is ready”) — sent through your workspace's connected mailbox, so it only arrives if one is connected under Settings → Connections. No mailbox, no email; the script page is always the source of truth either way. (If the result reads bland, see the question about placeholder output: a missing API key is the usual cause.)",
        tags: ["agent", "draft", "background", "run agent", "email"],
      },
      {
        q: "What are all the icons on the left bar?",
        a: `The rail is the loop, in the order work moves. Top to bottom: ${railSentence({ bold: true })}. The stages and their tabs: ${stagesAndTabs()}. Your profile and **Sign out** are in the menu under your initials, top right. Inside a stage, a strip along the top shows its Overview and tabs with count badges. A name followed by square brackets above is a **group**: the strip shows the group's name, and its pages appear on a second row once you are inside it. **More [...]** on Social posts is not a group but a menu at the end of its one row, holding the pages used less often.\n\nThe rail is narrow on purpose and the same at every window width: each entry is an icon with its name under it, so the page gets the room. You don't have to memorise any of it — **rest the pointer on a rail entry and a tooltip says what that module is for**. On a phone the rail becomes tabs along the bottom.`,
        tags: ["nav", "rail", "icons", "hover", "tooltip"],
      },
      {
        q: "Honestly — what IS this app? Give me the mental model.",
        a: "One sentence: it turns research into content, publishes that content, and then measures it — for one or more companies at once.\n\nThe loop, in the order the rail reads it (Research and Ideas feed every format; Measure reads them all):\n\n**1. Set up** — a key so the AI works, and the accounts you publish to (Settings → Connections).\n**2. Decide what you are about** — Topics (Ideas → Topics: the themes everything hangs off), a Channel (for video) and tone (Brand).\n**3. Research** — Intel finds videos that beat their own channel’s average, grouped under the Topic they match; any one becomes an article, video or social **Idea** on one board, in its Topic’s lane.\n**4. Make it, one stage per format** — **Articles**: the autopilot writes approved ideas with images and SEO, and they go to your site on the publish day (or by HTML export). **Social posts**: written, approved and queued into your posting slots. **Video**: scripts and renders, when the video studio is on.\n**5. Inbox** — the gates: nothing goes out until its checks pass; the Inbox shows what a person must decide.\n**6. Measure** — what ranked and what got clicked, measured or a dash, never invented.\n\nYou can stop at any stage. Plenty of people only ever use Social posts, or only ever use Articles.",
      },
      {
        q: "I don't know where to start. What's the shortest path to something real?",
        a: "Post one thing to one network. It exercises the whole publishing spine and takes about two minutes:\n\n**1.** Go to **Social posts → Compose**.\n**2.** Under *Post to*, click **one** account — pick LinkedIn, Facebook or X. (Instagram, Pinterest and YouTube cannot accept a text-only post, so avoid those for this first run.)\n**3.** Type a sentence in the text box.\n**4.** Leave it on **Post now**, or pick **Schedule** and choose a time if you would rather it did not go out yet.\n**5.** Press the button.\n\nThen open **Social posts**: the queue shows anything waiting, and Recently published shows what went out, with a separate status per network.",
        tags: ["first", "start", "lost", "quick win", "publish"],
      },
      {
        q: "Why does the AI output look generic or obviously fake?",
        a: "Almost always because no working API key resolved for the workspace you're in, so the app fell back to **placeholder text** instead of failing outright. That fallback is deliberate — a missing key shouldn't break every page — but it does mean bad output can look like real output.\n\nTell-tale signs: text that mentions *mock*, ideas labelled `[mock N: no API key]`, or copy that could describe any channel.\n\nFix: **Settings → Keys**, paste a key for the workspace you're actually in, and make sure the model you've selected belongs to that provider. Keys are **per workspace** — one company's key is never used by another, so a new workspace starts with none.\n\nTwo other causes are named on a card in the **Inbox**: a provider that is refusing this workspace's calls (out of credits, over its limit, a rejected key), and a provider that **no longer offers the model** the workspace is set to — pick another under **Settings → Workspace**, and on any channel, article or script set to it.",
        links: [{ label: "Settings → Keys →", href: "/admin/api-keys" }],
        tags: ["mock", "fake", "placeholder", "generic", "api key", "not working"],
      },
      {
        q: "How do I know when the AI is working on something?",
        a: "A **sparkle chip appears in the top bar** whenever a generation is running for your workspace — post images, Agent script runs, voice/audience training, starter ideas, video renders. It pulses with a count while things run; click it for per-item progress. When something finishes, the chip shows a check for a few seconds and **the page refreshes itself**, so the result (the image on a post, the new ideas) appears without you reloading. No chip means nothing is running — instant generations like the Draft-with-AI buttons show their progress on the button itself instead.",
        tags: ["progress", "status", "running", "generating", "spinner", "activity"],
      },
      {
        q: "I pressed an AI button and nothing changed. Why?",
        a: "The line at the top of the page says why. Since 31 December 2026 every button that asks the AI ends with a sentence: what it made, or what stopped it.\n\n- **Everything is paused**: resume it under Settings → Automation. Nothing is stored or spent, and what you typed stays in its box.\n- **A provider is refusing** this workspace's calls (out of credits, a rejected key): the sentence names it. Fix it under Settings → Keys.\n- **The article is protected from rewrites**: turn the protection off first.\n- **The answer couldn't be used**: nothing was changed, so press again.\n- **Every title it wrote stated a figure nobody has a source for**: none is shown. Try again, or write your own.\n\nWhen you rewrite one section of an article, its pictures stay. If the AI left a link out, the sentence says so, and the text before it is under **Versions**.",
        links: [{ label: "Settings → Keys →", href: "/admin/api-keys" }],
        tags: ["button", "nothing happened", "silent", "paused", "refused", "improve", "rewrite"],
      },
      {
        q: "What are the “Draft with AI” buttons on description fields?",
        a: "Most description boxes — company profile, channel niche, topics, the social composer and more — have a small **Draft with AI** button. It writes a draft from what your workspace already knows (your profile, channels, topics, and anything you've typed into the form), then **proposes** it: you choose *Use it*, *Discard* or *Try again*, and nothing touches your text until you accept.\n\nNext to every button there's also an **instructions box** — type what you want (\"mention the London office\", \"keep it under ten words\") and press Enter or the button; the AI follows your steer, and an instruction alone is enough for it to draft even a short answer.\n\nTwo honest behaviours worth knowing: it **refuses instead of inventing** when there's nothing to draft from — an empty field in an empty workspace gets a hint about what to add first, not confident filler (your own rough text always counts, so “improve what I wrote” always works). And if no working AI key resolves, the proposal is **labelled as placeholder text** rather than being passed off as real.\n\nA few fields deliberately have no button: expert answers and voice-training samples must be a real person's own words, or the profiles trained on them are poisoned.",
        tags: ["assist", "draft with ai", "ai button", "autofill", "propose"],
      },
      {
        q: "Everything is empty and nothing seems to happen. Is it broken?",
        a: "Probably not — a fresh workspace genuinely has nothing in it, and this app deliberately shows an honest blank rather than filling the screen with sample data. A dash means **no data**, never zero.\n\nRun down these in order:\n\n**1. Is there a working AI key?** No key means generations quietly produce placeholder text. *Settings → Keys.*\n**2. Am I in the right workspace?** Keys, accounts, content and team are all per company. Check the switcher in the top bar.\n**3. Is there anything to measure?** Insights and Reports stay empty until something has actually been published — they're reporting surfaces, not generators.\n**4. Are the analytics connected?** Search traffic needs Search Console and GA4 connected; engagement needs a social account connected and posts that have gone out.\n\nIf all four are fine and a page is still blank, that page is telling you the truth about your data.",
        links: [{ label: "Settings → Keys →", href: "/admin/api-keys" }, { label: "Settings → Connections →", href: "/admin/connections" }],
        tags: ["empty", "blank", "broken", "nothing", "no data", "not working"],
      },
      {
        q: "What do the blog stages mean — drafting, review, approval, published?",
        a: "A post moves along one track, and the two middle stages are separate on purpose:\n\n**Drafting** — being written.\n**In review** (`draft_review`) — the AI has finished a draft and parked it. This is the checkpoint where a human reads it.\n**Approval** (`final_approval`) — reviewed and queued to go out, waiting on the final say.\n**Published** — live.\n\nThe split matters because automation is allowed to move a post *into* review, but only fully automatic mode may publish from approval — and even then the publish gates re-run first, so a post with unverified citations can never go out unattended.",
        tags: ["blog", "stages", "workflow", "draft", "review", "approval", "pipeline"],
      },
      {
        q: "Why are my thumbnails and featured images unrelated stock photos?",
        a: "Because your workspace is on the **mock image provider** — no image key resolved, so every render returns a stock photo picked from your prompt instead of a real generation. It's worth knowing this looks like success rather than failure: you get a real, good-looking photo, just not one that has anything to do with your title. Thumbnail Studio shows a banner whenever the provider actually resolving is the mock.\n\n**Real image generation is built in** — paste an **OpenAI** or **Google** key under Settings → Keys and the *Image generation* switch picks it up (Auto prefers OpenAI's gpt-image-1 because it renders legible text more reliably, which thumbnails need). Renders are stored durably with your other files, and the studio's Clone analysis genuinely *looks at* the reference image.\n\nWith a real provider the `Require images to publish` gate under Brand → Tone & motifs does exactly what it says; on the mock it can gate a post behind an image that only ever will be stock — turn it off there if that blocks you.",
        links: [{ label: "Settings → Keys →", href: "/admin/api-keys" }, { label: "Thumbnail Studio →", href: "/thumbnails" }, { label: "Brand → Tone & motifs →", href: "/blog/brand" }],
        tags: ["thumbnail", "image", "placeholder", "stock photo", "gpt-image-1", "provider", "generation"],
      },
      {
        q: "Is there hover help on the buttons themselves?",
        a: "Yes. Anything with a small **?** next to it has a one-line explanation on hover — and some controls (the left-rail modules, the per-network *Customize* button, character counts) explain themselves when you hover the control directly.\n\nThey work on keyboard focus too, so tabbing through a form surfaces the same text. If you want the longer version, search for the same words here.",
        tags: ["hover", "tooltip", "popup", "help", "keyboard"],
      },
      {
        q: "How do I find an answer in Help?",
        a: "Type what you want to do in the search at the top of **Help** (**/** puts the cursor there). Every word counts, in any order and with any ending — *approved posts* finds *approve a post* — and the answers whose question says it come first, grouped by topic. Press one and it opens beside the list. The address names it, so **Copy a link to it** gives a link that opens the same answer, and Back closes it. **In** keeps the search to one topic; with nothing typed, the topics are listed to browse. Not quite it? **Ask Elsie** puts a question in her box for you to send: the open answer's, else what you typed. Ctrl/⌘+K finds Help answers from any page too. The **Owner's guide** tab is how the app works and what looking after it takes, in nine parts, and **What's new** lists every change.",
        links: [{ label: "Help →", href: "/help" }, { label: "The owner's guide →", href: "/help/guide" }],
        tags: ["help", "search", "find", "answer", "faq", "link", "copy", "guide", "owner's guide", "topics"],
      },
    ],
  },
  {
    // Built from lib/whats-new.ts, the list the Inbox's "What's new" card and Elsie's
    // "What changed recently" topic read, so the three can never disagree.
    id: "whats-new",
    label: "What's new",
    color: "var(--violet)",
    soft: "var(--violet-soft)",
    entries: [
      {
        q: "Where do I see what changed in the app?",
        a: `At the top of the **Inbox**: a **What's new** line says how many changes you haven't seen and names the newest. Press it and it lists the newest ones, each with a link to where it is. **Got it** puts the line away until something newer comes, for you, in every workspace you belong to.\n\nEach change of the last ${SHOW_DAYS} days is also marked on the page it is about: a small violet mark with a number at the right of the page's tabs, first in the row on a phone. Press it to read what is different on that page, then **Got it**. **Hide the marks on every page**, beside it, takes them all away at once, and so does **Hide them all, marks too** on the Inbox.\n\nIt only lists changes made after you joined the workspace, leaves out what your role can't open, and stays away when there is nothing new. Every change, older ones included, is listed under Help's **What's new** tab, newest first, and Elsie answers "what's new?" from the same list.`,
        links: [{ label: "Inbox →", href: "/inbox" }],
        tags: ["what's new", "whats new", "new", "changed", "changes", "update", "updates", "release notes", "recent"],
      },
      ...WHATS_NEW.map((e) => ({
        q: `${e.title} (${whatsNewDay(e)})`,
        a: `${e.body}${e.admin ? " (For admins.)" : ""}`,
        links: e.href ? [{ label: `${e.cta ?? "Open it"} →`, href: e.href }] : undefined,
        tags: ["what's new", "new", "changed", ...e.title.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3)],
      })),
    ],
  },
  {
    id: "channels",
    label: "Channels",
    color: "var(--purple)",
    soft: "var(--purple-soft)",
    entries: [
      {
        q: "How do I add another YouTube channel?",
        a: "Open **Channels** (the workspace's name in the header, or **Channels** on the rail for admins) and press **New channel**, the page's one main button; on a wide screen the header's **+ Channel** does the same. It starts the channel wizard: what the channel is about, its style, its YouTube link if it has one, competitors, and what sets it apart. When it finishes, its voice and audience are trained and starter ideas made in the background. A channel left before the last step waits under **Unfinished channels** at the foot of the list, to resume or let go. Editors can start channels unless an admin set **Who can start channels** to admins only (Settings → Workspace). Each channel has its own voice, audience, memory, ideas, scripts and templates.",
        links: [{ label: "New channel wizard →", href: "/onboarding/channel/new" }, { label: "All channels →", href: "/channels" }],
        tags: ["channel", "add", "switch", "multiple"],
      },
      {
        q: "How do I switch between channels?",
        a: "On **Channels**, press **Use this channel** on its row; the channel in use is marked **In use**. Inside a channel's pages, the channel picker at the top right switches too, and keeps you on the same kind of page. Ideas, Scripts and Video then open on that channel, and Elsie carries its niche, audience, voice and memory into every reply. With none picked, the oldest finished channel is in use. A channel that isn't finished (it waits under **Unfinished channels**) is never the one in use: press **Resume** to finish it.",
        links: [{ label: "All channels →", href: "/channels" }],
        tags: ["switch", "active channel", "use this channel"],
      },
      {
        q: "What's Channel Memory?",
        a: "Facts the writer keeps to in **every** script on a channel, so you never explain them twice. For example: \"Always cite original papers, not blog summaries.\" \"Avoid the word 'literally'.\" \"My audience already knows what compounding is.\" Open **Channels**, press the channel, and open **Memory**: type a fact and press **Remember this**, or **Forget** one, then **Save changes**. The panel **What the script writer is told**, beside the groups, shows them in the words the writer is given.",
        tags: ["memory", "durable facts"],
      },
      {
        q: "How do I re-link a YouTube channel after I switch handles?",
        a: "Open **Channels**, press the channel, and open **About the channel**. Under **YouTube channel**, type the new @handle and press **Link and retrain**. It looks the channel up, links it, and retrains the channel's default voice and its audience from its videos in the background, which takes a minute or two. Both keep their earlier version, which you can compare and bring back on the voice and audience pages. If it can't train (no AI key answered, or fewer than three videos with text), the voice stays as it was. Save any other changes first: the button waits while the page has unsaved ones.",
        tags: ["relink", "youtube", "retrain"],
      },
    ],
  },
  {
    id: "voice-audience",
    label: "Voice & audience",
    color: "var(--brand)",
    soft: "var(--brand-soft)",
    entries: [
      {
        q: "How does the AI learn my voice?",
        a: "On linked channels we pull your top 10 videos (5 most-viewed + 5 most-recent ≥ 3 min), pull transcripts, and produce a structured voice profile: archetype, delivery, rhetoric, diction, signature phrases. For custom channels we generate a baseline from your description and improve as you add writing samples.",
        tags: ["voice", "training"],
      },
      {
        q: "Can I borrow another creator's voice?",
        a: "Yes. Channels → Voice → **Borrow a voice** sidebar. Paste any `@handle` — we train a new profile from their transcripts and save it as a separate voice you can pick per script.",
        tags: ["borrow", "voice"],
      },
      {
        q: "Can I have multiple voices in one channel?",
        a: "Yes — add as many profiles as you want; mark one as default. On any script, pick a different voice from the **Voice** dropdown in the Canvas toolbar.",
        tags: ["voice", "multiple"],
      },
      {
        q: "How do I refresh the audience avatar after my channel evolves?",
        a: "Channels → Audience → **Refresh avatar from YT data**. Heads up: this overwrites manual edits.",
        tags: ["audience", "refresh"],
      },
    ],
  },
  {
    id: "brand",
    label: "Brand",
    color: "var(--pink)",
    soft: "var(--pink-soft)",
    entries: [
      {
        q: "What is the Brand module actually for?",
        a: "It holds what the writing and the pictures draw on, so you set it once instead of restating it in each prompt. If output keeps coming back sounding wrong, this is usually the page to fix rather than the prompt.\n\nBrand is one page in seven groups. Each says in one line what it holds now, and **In place** or **Missing**:\n\n· **Colours and type**: the primary, second and accent colours and the fonts.\n· **Logo and footer**: the logo address and the footer credit on published articles.\n· **Post images**: the style post pictures are made in and the branded frame on them.\n· **Company**: your website, what the company does, its industry and who it is for. This grounds every article.\n· **What makes us different** and **Products and services**: lists the writer is given as fact, in your order.\n· **Documents the writing draws on**: files or pasted text whose words the writer may use (never quoted word for word). Each can be in use or not.\n\nPress a group to open it. Change as much as you like, then press **Save changes** once at the top. It says how many changes are waiting, and saves only those. If you open another page before saving, your changes are there when you come back. What is saved is used by everything written and made from then on; nothing already published changes.\n\nAn admin can change every group; an editor can change Company, except the website's address; a viewer reads it all. **Kept elsewhere, used here** lists what the writing also uses but is changed on its own page: Tone & motifs, Topics, Experts and personas, Keywords, the social accounts, and the app's own colour and logo (Settings → Workspace). **Topics** live under Ideas → Topics since they organise the board rather than the identity.",
        links: [{ label: "Open Brand →", href: "/brand" }],
        tags: ["brand", "identity", "tone", "what is", "save", "groups", "company", "colours", "logo", "documents", "differentiators", "products"],
      },
      {
        q: "How do I get real customer stories into my articles and posts?",
        a: "With **Brand → Customer stories**. Publisher never makes up what a customer said, so it can only quote what you collect there.\n\n· **Ask a customer.** An admin types their name and presses **Make the link**. Copy the message and send it yourself: Publisher sends nothing. The customer sees four short questions, needs no account, chooses whether they may be named, and ticks that their words may be published. Without that tick nothing is sent.\n· **Or add words you already have**, from an email, a review or a call, with the customer's yes.\n· **Read it first.** A new story waits in the admins' **Inbox**. Untick a sentence to leave it out; the words themselves can't be changed. Nothing uses the story until an admin presses **Use it in the writing**.\n· **After that** the writers may quote it in articles, posts, captions and scripts, and are told the six newest stories each time. **Write a post** starts one with the customer's words, **Start an article with it** makes an article with the story as its notes.\n\nA quotation that isn't word for word is marked in an article as having no source, and a post is rewritten.",
        links: [{ label: "Customer stories →", href: "/brand/stories" }],
        tags: ["customer", "stories", "testimonial", "quote", "case study", "reference", "client", "review", "success story", "ask"],
      },
      {
        q: "Can I post a customer's words as a picture?",
        a: "Yes, for a story that is in use. Under **Brand → Customer stories** an editor unfolds **Make a picture of it** and sees each line that fits, drawn in your colours with your logo, and who said it. Press one: it is kept in **Media** and opens in a new post, which you write and send as usual. Instagram takes no post without a picture, so this is how a customer's words get there.\n\nThe words are set by Publisher, not by an image AI, so they are exactly the customer's, and it costs nothing. Somebody who isn't to be named stands there as *One of our customers*. A line longer than 240 characters is left out, and so is one in an alphabet other than Latin, Greek or Cyrillic. Emoji are left off the picture.",
        links: [{ label: "Customer stories →", href: "/brand/stories" }, { label: "Colours and logo on Brand →", href: "/brand" }],
        tags: ["customer", "quote", "picture", "image", "graphic", "testimonial", "instagram", "post", "card"],
      },
      {
        q: "A customer doesn't want to be named, or changed their mind. What now?",
        a: "**Not to be named:** the writers only get \"one customer\". The name and organisation are shown to admins alone, and a story whose sentences contain them isn't used until an admin leaves those sentences out or ticks that they don't give away who it is.\n\n**Changed their mind:** open the story under **Brand → Customer stories** and press **Stop using it** (under *Leave sentences out, or stop using it*). Nothing new will quote it, and the page lists the articles, posts, scripts and pictures in Media that have its words in them. Those stay as they are until you change them, also on your website and the networks. Once stopped, an admin can also **Delete** the story.",
        links: [{ label: "Customer stories →", href: "/brand/stories" }],
        tags: ["customer", "anonymous", "name", "permission", "consent", "withdraw", "take back", "remove", "privacy"],
      },
      {
        q: "What do the two previews on Brand show?",
        a: "Beside the groups, Brand shows what your choices make, before you save.\n\n**The post picture** is the branded frame drawn by the same code that frames real posts, on a stand-in picture: your logo, colours, handle, website and network icons in the layout you picked, with a sample headline. It follows what you type (a colour still being typed keeps the saved one until it is a colour). Nothing is generated or spent. The heading font isn't on it: the frame always sets its own type.\n\n**What the writer is told** is the text an article's writer is given about the company, word for word: the company line, the differences and products, the tone guardrails and your documents in use (a long one cut to its share, marked as an excerpt). **Not told yet** lists what is missing from it. A document you upload counts once it is saved and read.",
        links: [{ label: "Open Brand →", href: "/brand" }],
        tags: ["brand", "preview", "frame", "post picture", "writer", "brief", "prompt", "what the writer is told"],
      },
      {
        q: "What's a Topic, and why would I bother?",
        a: "A Topic is a theme this company publishes about — \"Nonprofit fundraising\", \"Content-led SEO\". It is the spine of the whole loop.\n\n· **Research** tags each result with the Topic it matches, can list one Topic's results on their own, and **Make an idea** pre-fills that Topic.\n· **Ideas** is one board in Topic lanes: article, video and social ideas side by side, and discovery runs per Topic so every idea the engine writes arrives knowing what it is about.\n· **Articles, Social posts, Video** carry it onto the article, the post, the script.\n· **Measure → By Topic** shows what each one earned, per format — measured or a dash.\n\nManage them under **Ideas → Topics**: name, one line, related phrases (they drive the keyword matching), priority (leads discovery and is filled first), archive. Each Topic has its own page with its ideas, what was made and what went out.\n\nDeleting a Topic only clears the tag — it never deletes the content that was tagged with it.",
        links: [{ label: "Manage topics →", href: "/ideas/topics" }],
        tags: ["topic", "theme", "tagging", "reports"],
      },
      {
        q: "How do the Topics, Keywords and Experts tabs work?",
        a: "All three are tabs of **Ideas**, each one screen.\n\n**Topics** — **New Topic** is the one filled button (its form opens by itself while there is none). Chips **Active**, **Suggested** (editors: keyword clusters and Research themes no Topic covers, each with **Add as Topic** or **Discard**) and **Archived**. Press a Topic and it opens beside the list: its counts, what its next discovery run asks for, and — for editors — its name, description, related phrases and priority with **Save**, then **Discover ideas**, **Archive** or **Reactivate**; admins also **Merge into another Topic** and **Delete**. Every one of these comes back to the same Topic. With none open, the side says how ideas fare by where they came from.\n\n**Keywords** — the filled button is the next step: **Discover keywords with AI** on an empty list, **Classify all** while none is classified, else **Add a keyword**. **More** holds the rest — Discover, Classify intent, **Refresh volumes** (with a search-data key), and download or import the spreadsheet. One line finds a keyword and filters **All**, **Not classified** or **Paused**; tick rows and a bar appears to move, re-tier, pause, resume or delete them. **Edit** opens one row's editor; the bulb makes an idea from a keyword. Every action comes back to the same search.\n\n**Experts** — **Add an expert** is the one filled button. Chips **Experts** and **Audience personas**; a row opens the profile's own page, where its answers, Topics and kind are changed.",
        links: [{ label: "Topics →", href: "/ideas/topics" }, { label: "Keywords →", href: "/blog/keywords" }, { label: "Experts →", href: "/blog/experts" }],
        tags: ["topics", "keywords", "experts", "personas", "suggested", "merge", "archive", "discover", "classify", "refresh volumes", "spreadsheet", "csv", "bulk"],
      },
      {
        q: "Why does a Topic's YouTube number say kw — and how do I make it the real video's?",
        a: "**kw** means the figure includes channel videos *matched by keyword*: their titles mention the Topic's name or phrases, which is a guess. Make it exact by linking each production project to its upload: on the project's page, under **YouTube video**, paste the watch, share, Shorts or Studio link (or pick one of the suggested uploads). That video then counts for the project's Topic as its own — views and retention from the YouTube audit — and is never also matched to another Topic by its title. One video belongs to one project, and linking ticks the checklist's **Uploaded** step if nobody has. Numbers appear once the video has views in the audit's 90 days and the audit has been read.",
        links: [{ label: "Measure → By Topic →", href: "/measure/topics" }, { label: "Production →", href: "/production" }],
        tags: ["youtube", "video", "topic", "kw", "keyword", "link", "upload", "views", "retention"],
      },
      {
        q: "I refined my channel's voice and don't like it — can I go back?",
        a: "Yes. A channel's **voice profiles** and its **audience avatar** keep **versions**: every Simple-mode refine, **Retrain from samples**, Advanced edit, section edit, refresh from YouTube and restore keeps the state it produced (the first change also keeps how it was before). Under **Versions** on the Voice or Audience page, each says what made it, who and when; **Compare with now** lists the fields that differ, and **Restore** brings it back — what's there now is kept as a version too, so a restore can be undone the same way. Writing samples are what training reads, not part of a version: Simple mode reads them alongside your instruction, and **Retrain from N samples** re-derives the voice from them alone. A refresh from YouTube that fails now leaves the avatar as it was.",
        links: [{ label: "Channels →", href: "/channels" }],
        tags: ["voice", "audience", "avatar", "versions", "restore", "undo", "retrain", "samples", "persona"],
      },
      {
        q: "Do our social posts actually send people to the articles?",
        a: "Once GA4 is connected (Settings → Analytics), each sync also reads **the visits social brought**: the last 28 days of sessions by landing page, source and campaign, kept as one rolling snapshot the next sync replaces. Only social visits are kept — a network as the source (GA4's spellings like lnkd.in or t.co count as LinkedIn and X), medium \"social\", or one of your campaigns' codes. An article's **Results** group shows **Visits it brought** by network and campaign, with how many were engaged and the key events in them (see “What did my articles lead to?”); a **campaign's page** shows the sessions its tagged links brought and which articles they landed on. It works because the app tags the links it sends per network (utm_source = the network, utm_campaign = the campaign's code) — a campaign without its own code can't be told apart from other posts.",
        links: [{ label: "Campaigns →", href: "/setup/schedule" }, { label: "Analytics settings →", href: "/admin/analytics" }],
        tags: ["ga4", "attribution", "utm", "sessions", "visits", "campaign", "social traffic", "performance"],
      },
      {
        q: "Which searches find my articles — and where do my keywords rank?",
        a: "Once Search Console is connected (Settings → Analytics), each sync also reads **what people searched**: the last 28 days by page and search, kept as one rolling snapshot that the next sync replaces. An article's **Results** group lists the searches that found it — clicks, impressions, CTR and Google's average position for each, with its focus keyword marked (or a note that it isn't among them). **Keywords** gains a **Google** column: each keyword's position over the same 28 days, weighted by impressions across every page that showed for it, with the page that did best. A dash means no impressions in the window, or not synced yet. Each page keeps its top 20 searches, plus every search that is one of your keywords.\n\n**Week by week**: each keyword's position is also kept once a week (Monday to Sunday, once Search Console has settled the week, eight weeks back). The **Week** column shows the latest week and the change from the week before (▲ is higher in Google; hover for every week kept); Measure's **Keywords that moved** lists who rose and fell most; and when a keyword that was on page one with real impressions drops below it, the **Inbox** says so. Volumes refresh by themselves once a month (with a search-data key under Settings → Keys); **Refresh volumes** still does it at once.",
        links: [{ label: "Keywords →", href: "/blog/keywords" }, { label: "Analytics settings →", href: "/admin/analytics" }],
        tags: ["search console", "queries", "rank", "position", "keywords", "gsc", "seo", "performance", "week", "movers", "page one", "volumes"],
      },
      {
        q: "What did my articles lead to?",
        a: "Once GA4 is connected (Settings → Analytics), each sync reads the visits that **began** on each article and the **key events** in them: the actions your GA4 counts as results, such as a sign-up, a form sent or a purchase. They count only if they're marked as key events in GA4 (Admin → Events). Settings → Analytics lists the ones your site marks.\n\n· An article's **Results** group opens on **What it led to**: visits that began there, the key events in them, and the share of those visits that had one, over 28 days against the 28 before.\n· **Measure** has a fifth figure, **Key events**, and What worked gives an article's key events under its clicks.\n· **Visits it brought** gives the key events in the visits each network sent.\n\nA site that marks no key events in GA4 shows a dash that says so, never a 0. Mark one in GA4 and the next sync counts it.",
        links: [{ label: "Measure →", href: "/measure" }, { label: "Analytics settings →", href: "/admin/analytics" }],
        tags: ["key events", "conversions", "goals", "ga4", "results", "sign-ups", "leads", "sales", "landing page", "what it led to"],
      },
      {
        q: "Do AI answers show or send people to my articles?",
        a: "An article's **Results** group has **From AI**:\n\n· **In Google's AI answers**: the clicks and appearances Search Console reports for the page in AI Overviews and AI Mode over 28 days (Google gives no position there). If Google wouldn't give these figures for your site, it says why. Settings → Analytics says whether the last read worked.\n· **Visits AI assistants sent**: visits from ChatGPT, Perplexity, Gemini, Copilot, Claude and others that began on the article, from the source GA4 records, with the key events in them.\n\nBoth arrive with the regular sync. Nothing is added to your website, and nothing is estimated.",
        links: [{ label: "Analytics settings →", href: "/admin/analytics" }],
        tags: ["ai", "ai overviews", "ai mode", "chatgpt", "perplexity", "gemini", "copilot", "claude", "assistants", "generative", "search console", "ga4"],
      },
      {
        q: "How many people came to an article from our emails?",
        a: "Open the article and its **Results** group: **Visits from email** lists the visits of the last 28 days that began on it from an email, by source, with the key events in them. The **Email to subscribers** card says the total too, once an email has been written there.\n\n· The figures are Google Analytics' own and arrive with the regular sync.\n· **newsletter** is the link Publisher puts in its email. Your email tool may replace that name with its own, such as mailchimp.\n· It counts every email that links to the article, not only the one written here.\n· A link without tags in an email counts as a direct visit, so it isn't in this list. Links in the emails Publisher writes are always tagged.",
        links: [{ label: "Articles →", href: "/blog" }, { label: "Analytics settings →", href: "/admin/analytics" }],
        tags: ["email", "newsletter", "visits", "subscribers", "mailchimp", "ga4", "clicks", "results"],
      },
      {
        q: "Is Google showing my articles the way Publisher wrote them — and has it indexed them?",
        a: "Two checks run by themselves, once a week, and only read:\n\n· **What the live page shows Google**: after each publish, and weekly for every live article, Publisher reads the page's own `<title>` and meta description and compares them with the SEO title and description it sent. A theme or SEO plugin that cuts them, replaces them or drops them is caught. Articles → Website lists the articles that differ, with what each page shows; an admin can **Re-send SEO fields** to all of them in one press, and the pages are read again. The Inbox says so once for the workspace.\n· **In Google**: Search Console's URL Inspection says, per live article, whether Google has indexed it, when it last read it, and Google's own reason when it hasn't. The article's **Results** group shows it (an editor can **Ask Google again**), Measure shows **N of M articles in Google**, and an article still not indexed two weeks after it went out reaches the Inbox with what usually helps.\n\nNothing on the website is changed by these checks; only Re-send changes it, and only when an admin presses it.",
        links: [{ label: "Website →", href: "/website#live-seo" }, { label: "Measure →", href: "/measure" }],
        tags: ["seo title", "meta description", "title", "description", "indexed", "index", "indexing", "url inspection", "crawl", "not indexed", "noindex", "google", "re-send", "squirrly", "yoast"],
      },
      {
        q: "Which searches am I nearly winning?",
        a: "**Keywords** opens with **Searches you're nearly winning**, from Search Console's last 28 days:\n\n· **Nearly on page one**: a page at positions 8 to 20 with 20 or more appearances.\n· **Shown but not clicked**: on page one, 50 or more appearances and no click — usually a title or description that doesn't earn it.\n\nEach row has one button. **Track it** adds the search to Keywords. Once it's tracked and the page is an article, it becomes **Make a refresh idea** or, for one shown but not clicked, **Suggest a new title**. Both are ideas on the Ideas board that wait for a person to approve them.\n\nA keyword Google hasn't shown your site for in eight weeks is marked **Google doesn't show you for this yet**, with the closest search it does show you for.",
        links: [{ label: "Keywords →", href: "/blog/keywords#nearly" }],
        tags: ["nearly", "page two", "page one", "position", "not clicked", "ctr", "refresh", "title", "track", "keywords", "search console", "opportunities"],
      },
      {
        q: "What are keyword difficulty and \"Questions people ask\"?",
        a: "Both come with a **DataForSEO** key under Settings → Keys. A **SerpApi** key gives the questions but not difficulty (its free plan had 250 searches a month in December 2026), and is asked first for them when both keys are set. Keywords Everywhere's API gives neither.\n\n· **Difficulty** is how hard it is to reach page one of Google for a keyword, 0 to 100: under 30 is **within reach**, 30 to 59 **takes work**, 60 and over **hard**. It arrives with every volume refresh (More → Refresh volumes, and the monthly refresh). It isn't **Competition**, which is how many advertisers bid. An idea's score gets +10 for a keyword within reach and −10 for a hard one; an unmeasured keyword gets neither.\n· **Questions people ask**, under a keyword, fetches the questions Google lists in its \"People also ask\" box. Each can become an idea with **Make an idea**, and an article whose focus keyword has questions kept is outlined to answer the ones that fit. Questions are fetched again only after 90 days.\n\nEach lookup costs a little at DataForSEO (about a quarter of a cent a question lookup, about 13 cents for a thousand difficulties), or one search of the plan at SerpApi. An admin sets how many a month under **Settings → Keys → Search data: lookups a month**; when they're used, lookups stop until the 1st.",
        links: [{ label: "Keywords →", href: "/blog/keywords" }, { label: "Search data caps →", href: "/admin/api-keys#search-data-caps" }],
        tags: ["difficulty", "keyword difficulty", "people also ask", "paa", "questions", "dataforseo", "serpapi", "keywords everywhere", "cap", "lookups", "idea score", "priority"],
      },
      {
        q: "Why are my search figures missing?",
        a: "Most often because Google hasn't let Publisher read your site. Search Console only shows a site's figures to the people its owner has added. Settings → **Analytics** then says **no access yet** beside Google Search Console, and the Inbox says so too.\n\nUnder **Get access to your search figures** you find a message, ready to copy, for whoever looks after your website. It names the address to add and the four steps; **Restricted** permission is enough, and Publisher can only read. Publisher sends nothing itself.\n\nIf your Google account can already read the site under another name (Google lists https://www.example.com and example.com separately), press **Use this one**. If another Google account of yours has access, connect that one instead. If your account owns only the old http:// address in Search Console, the page tells you how to try adding the https:// one yourself.\n\nGoogle keeps http:// and https:// apart, and an https website's http:// entry holds next to nothing, so don't enter that one.\n\nPublisher tries every few hours by itself, or at once with **Check again**. The first time Google answers, it also pulls the last 16 months.",
        links: [{ label: "Analytics settings →", href: "/admin/analytics#search-access" }],
        tags: ["search console", "no access", "permission", "restricted", "403", "refused", "clicks", "impressions", "dash", "missing", "property", "owner"],
      },
      {
        q: "Is GA4 measuring the right website?",
        a: "Each sync reads which websites your GA4 property measures (its web data streams) and how many visits it recorded over 28 days. It also reads which Google Analytics tag your home page sends its visits to. If that isn't this property's, the Inbox says so: a property can name the right website and still be an old one that nothing is sent to. When your Google account can see the right property, press **Use this one** under Settings → Analytics; otherwise you find a message there, ready to copy, for whoever looks after your Analytics. When Search Console is missing too, one message asks for both. Until it is put right, Measure, Insights, an article's Results and a campaign's page say beside the visits that they aren't the website's.\n\nThe Inbox also warns when none of them is the website Publisher publishes to, when the property measures no website, or when it recorded under 10 visits a week and fewer than Google search alone sent. Settings → Analytics shows the answer, with **Check now**, and lists the events your site records, the ones that look like leads first, and how to mark one as a key event in GA4.\n\nWhen Google refuses Publisher your search figures, see \"Why are my search figures missing?\"",
        links: [{ label: "Analytics settings →", href: "/admin/analytics#ga4-site" }],
        tags: ["ga4", "tag", "measurement id", "G-", "gtm", "tag manager", "property", "data stream", "wrong site", "visits", "sessions", "key events", "leads", "events", "search console", "permission", "restricted", "403"],
      },
      {
        q: "Can I use my own picture for an article's featured or OG image?",
        a: "Yes — in the article's **Pictures** group (beside its text), each image has **Or from your device or Media**: upload a file (PNG, JPEG, GIF, WebP, AVIF or TIFF, up to 15 MB) or pick one already in **Media**. It is cropped to the brand's size for that image (Brand → Tone & motifs sets them; 1920×1080 and 1200×630 by default) around what the picture is about — never stretched or letterboxed — and re-saved as a JPEG a site will accept. The **OG image** gets your logo lockup composited on, exactly like a generated one (and the featured image too when the brand puts its mark on body images); if the lockup can't be added, the image says so and the publish gate holds it. A picture you chose counts as reviewed, and an upload is also kept in Media to use again. Attaching by URL still works as before.",
        links: [{ label: "Articles →", href: "/blog" }],
        tags: ["image", "featured image", "og image", "upload", "media", "crop", "lockup", "logo"],
      },
      {
        q: "Where is everything on an article's page now?",
        a: "Since 9 December 2026 an article is one page. Its **text** comes first: the title, the editor, the **Improve** menu (outline, FAQ, key takeaways, A/B titles, meta tags, alt text, an outside source, notes for the publisher), Regenerate or Revise, and Versions.\n\nBeside it, **Before it goes out** lists the required checks — \"10 of 11 required pass\" — and each failing one has **Fix**, which opens the place it is fixed and puts the cursor there. Under it are eight groups, one open at a time: **Search** (focus keyword, slug, meta title and description, the Google preview), **Share cards** (the OG title and description, the social preview), **Pictures**, **Writing** (audience, Topic, length, template, reading level, expert, model), **Voice** (the motif weights), **Going out** (schedule, WordPress, Download HTML, sharing on social, video), **Review** (reviewer, comments, citations) and **Results** (what its visits led to, search, AI answers, visits and the posts that pointed at it, once it is live).\n\nONE **Save** at the top writes the text and every setting together, says **Unsaved changes** until you press it, and brings you back with the same group open. Under the text, **Improve it** holds the findings (\"Address these\"), readability by section and internal links, and **How it will look on the site** the preview; both load when you open them.\n\nWhen a required check holds the article, a notice under the title says which, with **Fix it** — and, for an admin, **Override and move it on…**, the same override the Inbox has. Old links that named a tab (`?tab=optimize`, `?tab=assets`…) open the group it became.",
        links: [{ label: "All articles →", href: "/blog" }],
        tags: ["article", "editor", "page", "save", "checks", "fix", "groups", "search", "pictures", "going out", "review", "results", "improve", "tabs", "optimize", "assets", "distribute"],
      },
      {
        q: "What can the article editor's toolbar do?",
        a: "Beyond bold, lists, quotes and links, the article editor (the text, first on the article's page) can:\n\n· **Insert an image** — pick from this article's own images or the workspace's **Media**; it goes where the cursor is, and publishing puts it in the site's media library like any other.\n· **Insert a table** — a header row and two rows to fill in.\n· **Link to one of your articles** — the link box lists your live articles, so an internal link is a pick, not a copy-paste.\n· **Paste Markdown** — text from a chat window, a README or notes app (## headings, - lists, **bold**, [links](…)) arrives formatted instead of with the symbols showing. Links are kept only when they're web, email or on your site.\n· **Keyboard shortcuts** — Ctrl/⌘+K a link, Ctrl/⌘+Alt+2/3/4 a heading, Ctrl/⌘+Alt+0 a paragraph, Ctrl/⌘+Shift+7/8 a list.",
        links: [{ label: "Articles →", href: "/blog" }],
        tags: ["editor", "toolbar", "image", "table", "link", "markdown", "paste", "shortcuts", "article"],
      },
      {
        q: "Can I see how an article will look on our website before it goes live?",
        a: "Yes — under the article's text, **How it will look on the site** opens the preview. It takes a real page of your connected site (your newest live article there, or the home page) and puts this article in place of that page's own headline, featured image and body, rendered exactly as publishing will send it — so you see your theme's fonts, widths, colours, header and footer. Switch between **Desktop** and **Phone**, or **Open full size**. A bar at the top says which page the look came from; if that page has no article layout, its stylesheets go round a plain article, and with no site connected it's a plain readable page. Scripts don't run in the preview, so menus, sliders and embeds sit still (an embed shows as a labelled box). After a hand-off as a WordPress draft, the card also links **WordPress's own preview** of that draft (you'll need to be signed in to WordPress).",
        links: [{ label: "Articles →", href: "/blog" }],
        tags: ["preview", "look", "theme", "website", "wordpress", "draft", "phone", "mobile"],
      },
      {
        q: "Can a client approve an article without an account?",
        a: "Yes — open the article once it is at final approval, and in its **Going out** group use **Ask a client** (admins): say who it's for and how long the link stays open (3, 7 or 14 days), press **Make a link**, then copy the link and send it. For a client with a page of their own (Settings → Clients), pick their name instead: the article shows on that page and there is no new link to send. Your client sees the article **as it will look on your site** — the same preview your team sees, pictures included — in your colours and logo, and answers **Approve** or **Send back** with a note. One answer per link; the link closes once they answer, on its date, or when you press **Turn off**.\n\n· **While the link is open, the engine won't publish the article** — even on the publish day or at a time you set. You still can, by hand. If the link ends without an answer, the article goes on as before.\n· **Send back** returns the article to review. Their note becomes a comment marked as theirs, and the article stays in review until someone resolves that comment (the check “The client's changes are done”). Then it moves on as usual, and you can ask them again.\n· **Approve** tells the team. Whether it also counts as final approval is up to this workspace: the tick under Ask a client, **a client's Approve counts as final approval**, is off to start with. Ticked, their Approve gives the article its day — the next publish day at 09:00 in the posting time zone, or the next day when there is no publish day, unless it already has one — and the checks run again before it publishes. With publishing set to Manual, a person still presses Publish.\n· The team is told of every answer in the bell, by email, and in Slack or Telegram where those are connected.",
        links: [{ label: "Articles →", href: "/publish" }],
        tags: ["client", "approval", "approve", "link", "no account", "share", "article", "send back", "final approval"],
      },
      {
        q: "I fixed something in a live article — how do I get it onto the site?",
        a: "Open the article and press **Update on WordPress…** (on the WordPress line once it's live). The page reads the post back from your site and shows exactly what would change against what's there now — words added and removed, block by block, plus the title, the description and any new featured or OG image. An admin presses **Update on WordPress** to replace the live post in place, at the same address; it's recorded with what changed. The same publish checks apply (a [NEEDS SOURCE] marker or a failing required check holds it, and says which), and if nothing differs it says so instead of sending. For a bigger rewrite that should go back through review, use a refresh instead.",
        links: [{ label: "Articles →", href: "/blog" }],
        tags: ["update", "wordpress", "edit", "live", "republish", "diff", "fix", "typo"],
      },
      {
        q: "How do I retire an old article, or merge it into another?",
        a: "Open the article, go to **Distribute**, and press **Retire or merge…** on the WordPress line. Choose where its address should point — one of your live articles (a merge) or any address — and you get a checklist so nothing becomes a dead end:\n\n1. **The 301 redirect** — ready to paste for Apache, Nginx or the WordPress Redirection plugin.\n2. **Your own links** — every article here that links to it; **Point them at the new address** changes them all (each saved as a version first; live ones then need **Update on WordPress**).\n3. **The old post on WordPress** — an admin can move it to draft from here, once the redirect is in place.\n4. **Record it** — the article is marked retired, says where it points, and stops producing refresh ideas.\n\nWhen an article is being **refreshed**, its Review group also shows what the revision changes against the live post, word by word.",
        links: [{ label: "Articles →", href: "/blog" }],
        tags: ["retire", "merge", "redirect", "301", "dead link", "internal links", "refresh", "diff"],
      },
      {
        q: "How does the content audit work?",
        a: "**Articles → Audit** reads every live post on your WordPress site (with no site connected, the pages you listed under Website → Site pages) and scores each one with the checks an article must pass before it goes out: filler phrasing, unsourced claims, thin text, links. Higher is worse. Each post gets one recommendation: **Rewrite** it at the same address, **Merge** it with a post it overlaps, **Retire** it (always a redirect, never a deletion) or **Fine as is**. Nothing on your site changes.\n\nThe chips are the lists: **Needs doing** (every open rewrite, merge and retire), one per recommendation, and **Done or set aside**; the box finds a post by its title. Press a post and it opens beside the list with the reason, its score, words and ranking, and what the audit found. Its ranking and the end of its reason come from Search Console, for every page of the site: position, clicks and impressions over 28 days, or that Google showed it in no searches. A site without Search Console connected says so.\n\nAn editor acts on it: **Make a rewrite idea** (or merge, or retire) puts an idea on the Ideas board and opens the next post; **Set aside** moves it under Done or set aside; **Bring it back** returns it. **Run it again** reads the site afresh (an editor or admin), and an admin can clear the results under **More**. With nothing to read, the one button is **Connect a website**.",
        links: [{ label: "Audit →", href: "/blog/audit" }],
        tags: ["audit", "content audit", "rewrite", "merge", "retire", "old posts", "score", "ideas", "set aside", "slop"],
      },
      {
        q: "What is on the Website page?",
        a: "**Articles → Website** is where articles go when they publish, as five groups, one open at a time; each closed group says in a line how it stands.\n\n· **Connection** — the WordPress site and the user Publisher posts as. An admin connects it (the site's address, a username and an application password, then **Save and test**; it is saved only when the site lets Publisher in) or disconnects it.\n· **How articles land** (once a site is connected) — the SEO plugin, the author, categories and tags, whether to hand articles over as WordPress drafts, how addresses are made, and under **More** the post template and the SEO plugin's field names. An admin changes them and presses **Save**.\n· **Internal links** — which of your pages link to which, and the pages nobody links to. An editor presses **Read links from WordPress** to read the site's own links.\n· **Site pages** — the pages the writer may link to. An editor adds or removes one, or adds every published article at once.\n· **Download as HTML** — every approved or published article as a file, for a site that isn't WordPress.\n\nBeside them, **The last publish** says whether WordPress answered the last check (an admin can **Test the connection**, and it says what it found) and how the last article landed: how many SEO fields arrived, the featured picture, the pictures in the text, and whether the live page's share card is right.",
        links: [{ label: "Website →", href: "/website" }],
        tags: ["website", "wordpress", "connection", "seo plugin", "yoast", "rank math", "internal links", "site pages", "html", "health", "last publish", "share card"],
      },
      {
        q: "Why didn't WordPress keep my article's SEO fields?",
        a: "Publisher sends each article's SEO title, meta description, focus keyword, canonical address and share card to the SEO plugin chosen under **Articles → Website → How articles land**, then reads the post back: **The last publish** says how many arrived. WordPress keeps a field only when the plugin lets other apps write it, and drops the rest without an error.\n\nPublisher looks at the site with every check of the connection and says, in **How articles land**, when the plugin chosen isn't the one the site runs (\"Check the SEO plugin\"). Choose the one it names and press **Save**.\n\n· **Squirrly SEO** keeps its fields where no other app can write them. Choose **Squirrly SEO**, then press **Download the helper plugin** there and install it on the site (WordPress: Plugins → Add New Plugin → Upload Plugin, then Activate), then press **Test the connection**. The helper gives Publisher seven fields of its own and has Squirrly print them; posts Publisher didn't write are untouched, and a part of the page Squirrly is set not to print stays off.\n· **Yoast SEO** lets other apps write the SEO title, description and focus keyword from version 28, and the share-card fields from version 29.\n· **Rank Math**, **SEOPress** and **All in One SEO** take their fields at an address of their own, so they arrive just after the post does. SEOPress and All in One SEO are read back; Rank Math never says what it kept, so Publisher checks the live page instead. Rank Math also needs its setup finished on the site, and takes the canonical address only from a user it lets change it (an administrator).",
        links: [{ label: "Website →", href: "/website?open=landing" }],
        tags: ["seo fields", "seo plugin", "yoast", "squirrly", "rank math", "seopress", "all in one seo", "aioseo", "helper plugin", "0 of 6", "arrived", "meta description", "seo title", "share card", "wordpress"],
      },
      {
        q: "How do I schedule an article on the publishing calendar?",
        a: "**Articles → Calendar** is a month in your posting time zone: what went out (green), what is scheduled (blue) and each week's publish day. Articles at final approval with no time yet sit on one line above the month.\n\nAn admin schedules one by dragging it onto a day (at 09:00 unless it already had a time), or by pressing it and picking a day under **Give it a day** (**Move to**, for one already scheduled). To take one off, drop it on the line above the month or press **Take it off the calendar**; it waits at final approval again. A published article stays where it went out.\n\nPress any article and it opens beside the month: when it goes out, and every check that would hold it when its day comes, with **Open the article**. With no website connected, a person puts it on the site that day and admins get a notice. The same month is under Social posts → Calendar's **Show: Articles**.",
        links: [{ label: "Calendar →", href: "/blog/calendar" }],
        tags: ["calendar", "schedule", "publish day", "articles", "drag", "final approval", "won't publish", "time zone"],
      },
      {
        q: "At what time of day does the engine publish an article?",
        a: "Only inside the **publishing hours**, in your posting time zone. Where publishing is set to run by itself and the workspace has a publish day, the hours are **08:00 to 17:00** until an admin picks others under Settings → Automation, in the Articles card (or on the Settings list, **Publishing hours for articles**): 09:00 to 17:00, 07:00 to 19:00, 09:00 to 12:00, or any time of day. Every choice includes 09:00, the time a client's Approve gives an article.\n\n· **Outside the hours an approved article waits** — on the publish day before 08:00 it goes out from 08:00; after 17:00 it waits for the next publish day. The Articles overview says until when (\"Publish day: today, Thursday 24 Dec, from 08:00 · 2 ready, waiting until then\"), and Automation's next-sweep card says when publishing by itself next runs.\n· **An article a person gave a time keeps that time**, even outside the hours — a drag on the calendar, Give it a day, or a time typed on the article.\n· With no publish day, the hours still apply if an admin picked some: the engine publishes on any day, inside them. Left unset with no publish day, it publishes at any time, as before.\n· Publishing set to run at the time set, or Manual, is not affected.",
        links: [{ label: "Settings → Automation →", href: "/setup/automation" }, { label: "Articles →", href: "/publish" }],
        tags: ["publishing hours", "hours", "time of day", "publish day", "08:00", "17:00", "night", "weekend", "when", "autopilot", "time zone"],
      },
      {
        q: "What's the difference between an expert and a persona?",
        a: "An **expert** is a real person whose knowledge a draft speaks in — their experience, opinions, credentials and what they never claim. A **persona** is an audience the content is written FOR, like \"Compliance officer\"; it never speaks in a draft. Under **Ideas → Experts**, each profile says which it is (a role rather than a person is a persona — open it and press **This is an audience persona**).\n\nA draft speaks as the expert picked on the article, else the expert linked to the article's **Topic** (tick the Topics on the expert's page), else — when there is only one expert and they're linked to no Topic — that expert. Nothing else: a title merely sharing a word with an expert no longer makes the draft speak as them. Each draft records who it spoke as, and the expert's page lists those drafts.\n\n**Draft answers from source** reads a page or pasted text and drafts answers, but they wait under **Waiting for …** until the expert accepts them (as written or corrected) — they are never used in a draft, or treated as the expert's own words, before then.",
        links: [{ label: "Experts →", href: "/blog/experts" }],
        tags: ["expert", "experts", "persona", "personas", "sme", "speaks as", "topic", "audience"],
      },
      {
        q: "The Ideas board is long — how do I get through it?",
        a: "Each column in a Topic's lane shows its first **20** cards; **Show 20 more** under it adds the next twenty (the address remembers it, so a reload or a shared link keeps the view). For a flat list, switch to **Table** beside the search: every idea as one row — title, format, Topic, state, score, when it was added — open work first, 50 to a page, with the same tick boxes, so the bulk bar (approve, reject, set a Topic, delete — it appears at the foot of the screen when you tick an idea) works on a page at a time. Search, the Topic filter and the order apply to both views. On a card, **Topic** opens one picker for the board, and a social idea's **Edit** opens its own page.",
        links: [{ label: "Ideas →", href: "/ideas" }],
        tags: ["ideas", "board", "table", "show more", "pages", "bulk", "triage"],
      },
      {
        q: "Many ideas are waiting — can I decide them all at once?",
        a: "Open **Ideas → Review** and press **Sort them all at once**. Press **Suggest what to do with all**, and Publisher reads every waiting idea against what your company does, your Topics, and what you have written or approved already. Each idea then has a suggestion with a one-line reason:\n\n· **Approve**: it fits, and one can tell what it would say.\n· **Reject**, with the ground: off-brand, already covered (with what it is the same as), wrong audience, too broad, or out of date.\n· **Your call**: it rests on something only you know, its title has a blank in it that nobody filled in, or it states something nobody has a source for. These start on **Leave it**.\n\nChange what you see differently: every idea has **Approve**, **Reject** and **Leave it** beside it. The button at the foot says what it will do, for example *Approve 12, reject 9*. **Nothing is decided before you press it.** An approved article or post is then written in its turn; the page says how many are written in a week and how many are in line already.\n\n**Undo my last press** puts those ideas back to waiting for a day, except those already being made. An idea you leave stays waiting, and is not chosen for you next time. The suggestions are kept, so opening the page again asks no AI; ideas that came in since show **Read these too**, and **Suggest again** starts over, for example after you changed Brand. It reads 60 ideas at a time.",
        links: [{ label: "Sort the waiting ideas →", href: "/ideas/review/all" }],
        tags: ["ideas", "sort", "triage", "suggest", "bulk", "all at once", "approve", "reject", "many ideas", "backlog", "undo"],
      },
      {
        q: "How do I make posts from my own website?",
        a: "Open **Ideas**, press the arrow beside **New idea** and choose **Posts from your website**. Publisher lists the pages of your website, and has ticked the page that fits each Topic best.\n\n1. Tick up to four pages. The box above the list finds one by its name or address.\n2. Press **Suggest posts**. Publisher reads the pages and makes one AI call. Each suggestion shows the post's idea and, under it, the sentence of the page it rests on, word for word.\n3. Tick the ones you want, change the words or the Topic if you like, and press **Approve**. Nothing is saved before that.\n\nAn approved idea joins the line of posts to be written, and the page says about when that is. When its turn comes, the writer reads the page again, so the post says what the page says that day. **Draft now** on the idea writes it at once.\n\n**The link.** Each post leads to its page: in the first comment on LinkedIn and Facebook, in the text on Threads and Bluesky, on the pin on Pinterest. Instagram takes no link, and X gets one only where you ticked X under **Where posts lead**, since X charges more for it. This works even when **Where posts lead** is off.\n\n**What isn't listed:** legal and sign-in pages, lists of posts, and articles you published from here (those have their own share). If a page is gone by the time the post is written, no post is made and the idea says so.\n\nPublisher needs to know your website: its address stands on **Brand**, under **Company**.",
        links: [{ label: "Posts from your website →", href: "/ideas/website" }],
        tags: ["website", "pages", "posts from website", "repurpose", "site", "ideas", "blog", "old articles", "product page", "link", "suggest posts"],
      },
      {
        q: "How do I go through new ideas one at a time?",
        a: "Open **Review** on the Ideas tabs, or press **Review N discovered** on the board — the button keeps the board's search, Topic and format, so you review what you were looking at. The screen shows every idea still waiting for a yes or no, newest first: the list at the left, one idea in the middle with its buttons on top, and beside it what the idea was drawn from — the discussions it answers, each with its link — and a note when it looks like work you already have.\n\n· **Approve** says yes; the idea is drafted when its turn comes.\n· **Draft now** says yes and writes the article or the post straight away. You stay in the list, and the notice links to the draft; if nothing could be written, the idea stays in front of you with the reason. For a video idea the button is **Write the script**, which opens the script canvas.\n· **Not yet** passes the idea over and changes nothing: it stays in Discovered, and is marked *Not yet* in the list for this visit only. Nothing brings it back on a date — it is simply still there next time.\n· **Reject** says no; the notice then offers the four reasons, as on the board.\n\nEach press moves to the next idea and says what it did, with **Undo** beside it. The keys do the same: **A** approve, **D** draft now, **N** not yet, **R** reject, **U** undo, **J** and **K** next and previous. When everything left has been passed over, **Go through them again** starts over. Viewers can read the list, each idea and its evidence; only editors and admins decide.",
        links: [{ label: "Review ideas →", href: "/ideas/review" }],
        tags: ["ideas", "review", "triage", "one at a time", "approve", "reject", "not yet", "draft now", "evidence", "sources", "undo", "keyboard"],
      },
      {
        q: "How is the Ideas page laid out — where are Discover, Recompute priorities and the spreadsheet?",
        a: "The board comes first; everything else is one click from the top of the page.\n\n· **New idea** opens a short form: a title, its format (article, a video on a channel, or a social post), an optional keyword and a Topic. It stays open so you can add several.\n· **The arrow beside it** holds the other ways an idea arrives: **Discover ideas** (the engine looks for article or social ideas, for one Topic or the emptiest first), **Generate 10 video ideas** (while the video studio is on), **Posts from your website** (suggestions from the pages you tick) and **Import a spreadsheet** (article ideas from a CSV file).\n· **More** holds what is rarely pressed: **Recompute priorities**, **How article priority is calculated**, the **keyboard shortcuts**, and the spreadsheet downloads (article ideas, social ideas, keywords).\n· **The line above the board** finds a card: search titles (press Enter), pick a Topic or an order (they apply at once), a format chip, and **Board** or **Table**. Each one keeps whatever else you have chosen; **Clear** resets them. With more than one video channel, **Video** shows every channel's ideas and brings up a chip for each channel.\n· **The grey line** says how many approved ideas are in line, and about when the last one is written.\n· **Stalled** appears when nothing is making approved ideas. Press it to see only those, and the reason — drafting set to manual, a pause, no account to post to — with a link to change it. Ideas that only wait for their turn are not stalled. It also shows an idea that was tried but whose text couldn't be used. **Draft now** on a card makes one straight away.\n· **Duplicates** shows only the ideas that look like other open work. Nothing is merged or hidden until you press **Merge into it** on a card.\n\nTick an idea and a bar appears at the foot of the screen to approve, reject, tag or delete everything ticked.",
        links: [{ label: "Ideas →", href: "/ideas" }],
        tags: ["ideas", "new idea", "discover", "import", "csv", "spreadsheet", "recompute", "priorities", "stalled", "duplicates", "more", "layout"],
      },
      {
        q: "Why does an approved idea say \"Tried, not used\"?",
        a: "The engine wrote the post or the article, but the text couldn't be used, so nothing was saved. The card says why. The usual reasons: it kept stating a figure or a result nobody gave the writer, it came out nearly the same as a recent post, it named the wrong day, or it was too long.\n\nThe engine waits a day and tries again, then waits three days. After the third time it stops and leaves the idea to you. Meanwhile the ideas behind it get their turn.\n\n**What you can do:**\n\n· Open the idea and change its words. The engine then starts again.\n· If it states something that is true, press **It's fine** on the idea, or put the fact on Brand.\n· Press **Draft now** to try at once. That works however often it failed.\n· Press **Reject** if you no longer want it.\n\nThe idea's page lists every try under its history. When no AI provider answers at all, that isn't held against the idea.",
        links: [{ label: "Ideas →", href: "/ideas" }],
        tags: ["ideas", "tried", "not used", "stalled", "approved", "not written", "stopped", "why", "draft now", "engine"],
      },
      {
        q: "When will an approved idea be written?",
        a: "Its card says so, and so does its page: its place in line, and about which day the engine writes it. For example: \"#3 in line · written about 12 Jan 2027\".\n\n**How the day is worked out.** The engine writes a set number a week. Articles go highest priority first; with social ideas your Topics take turns, so the feed doesn't stay on one subject: the next one comes from the Topic whose last post is longest ago, and within a Topic they go in the order they were approved. One for your readers may go ahead when an admin has set how often posts are about you. The day moves when you change the weekly number, press **Draft now**, or approve or reject ideas. It is the day the text is written, not the day it goes out.\n\n**No day shown?** Articles without a weekly number show only their place. A card that says **Waits for a person** has no place: it asks for a change on your live website, or for a refresh of an article that is protected, retired or has no link in Publisher. The ideas behind it go first.\n\n**Too long to wait?**\n\n· Press **Draft now** on the idea.\n· An admin can raise the weekly number under **Settings → Automation**.\n· Reject the ideas you no longer want, and the others move up.\n\nThe Inbox warns you only when nothing is making approved ideas: a setting is off, everything is paused, the engine gave up on one, or an idea asks for a change on your live website.",
        links: [{ label: "Ideas →", href: "/ideas" }, { label: "Automation →", href: "/setup/automation" }],
        tags: ["ideas", "approved", "when", "in line", "turn", "queue", "next", "weekly", "how long", "stalled", "waiting", "draft now", "engine"],
      },
      {
        q: "Where do I change the tone of what gets written?",
        a: "Tone of voice lives in **Brand → Tone & motifs** as the 7 Motifs, alongside the asset policy. They're editable rows rather than fixed prompt text, and each piece resolves a weighted blend of them — so changing a Motif changes every future generation that uses it, without you touching any prompt.",
        links: [{ label: "Tone & motifs →", href: "/blog/brand" }],
        tags: ["tone", "motifs", "voice", "style"],
      },
      {
        q: "Is Brand per company or global?",
        a: "Per company. Brand, like keys, accounts and content, is scoped to the workspace you're currently in — check the workspace switcher in the top bar before editing, because it's easy to change the wrong company's identity when you run more than one.",
        tags: ["workspace", "multi-tenant", "scope"],
      },
    ],
  },
  {
    id: "writing",
    label: "Writing",
    color: "var(--green)",
    soft: "var(--green-soft)",
    entries: [
      {
        q: "Canvas or Script Builder — which one?",
        a: "**Canvas** is the default — Plan → Outline → Script on one page, with autosave, Highlight-and-Improve and Humanize, and the outline, the chat and the versions beside the words. Faster.\n**Script Builder Classic** is the 10-step structured workflow (Research → Frame → Title → Thumbnail → Hook → Payoffs → Draft → Edit → Export → Publish). Use it when you want explicit steps.\nSwitch to the builder with **More → Builder mode** at the top of a script; the builder's **Canvas mode** link comes back.\n\nThe builder shows its ten steps as a row at the top, a tick on each one done; press any step to go to it. The step's own button (Save the frame, Save the hook…) is the filled one until that step is done, then **Next** at the foot is.",
        tags: ["canvas", "builder", "writing"],
      },
      {
        q: "Where did a script's tabs, chat pane and history go?",
        a: "Since 9 December 2026 a script is one page. **Plan · Script · Shots** is a switch above the words: a script with words opens on **Script**, one without on **Plan**. Beside the words sit the **Outline** (its sections and when each starts, and retention markers), then **Chat about this script** and **Versions** (compare any two, Restore), each folded — an old link to the Chat or History tab opens those. **Title and settings** (model, template, voice) is folded under the title. **Find and replace** is in the editor's toolbar, beside Improve and Humanize. **Cut a Short**, **Track in production**, **Builder mode** and **Start over…** are under **More**; **Publish** — or **Run the agent** before there are words — is the one filled button.\n\nThe **Video** overview lists the scripts in draft from every channel (a **Channel** picker appears when there are two or more) under **All**, **No words yet** and **Written**, each with one button — **Open**, or **Write it** for a script with no words yet — and the renders running below.\n\nA script's length — in the editor's count, the outline and the lists — counts only the words read aloud: headings and stage cues on a line of their own take no time. (A script saved before 10 December 2026 shows its old length in the lists until it is saved again.)",
        tags: ["script", "tabs", "chat", "history", "versions", "outline", "more", "video overview", "where did it go"],
      },
      {
        q: "What does Humanize do?",
        a: "Rewrites the script to strip AI patterns, merge choppy sentences, replace abstractions with specifics, target ~6th-7th grade spoken readability, and optimize cadence for AI voiceover — while preserving your voice. Keeps the pre-Humanize text under **Versions** (beside the words) so you can restore it.",
        tags: ["humanize", "ai patterns"],
      },
      {
        q: "How do I rewrite just a paragraph without losing the rest?",
        a: "Highlight the text in the Canvas editor → click **Improve** → pick a quick instruction (Tighter / More vivid / Punchier hook / etc.) or type a custom one. Only the selection gets rewritten.",
        tags: ["improve", "highlight"],
      },
      {
        q: "What's the Prompt Library?",
        a: "Press **Ctrl+Shift+/** (or ⌘+Shift+/) in the assistant or a script's canvas chat to open it — or click **Prompts** next to the composer. 20+ categorized ready-made prompts for ideation, research, writing, structure, packaging. Click any to insert into the composer. (Plain **Ctrl+/** opens the Ask dock — the assistant — on any page.)",
        tags: ["prompt library", "shortcut"],
      },
    ],
  },
  {
    id: "intel",
    label: "Intel",
    color: "var(--blue)",
    soft: "var(--blue-soft)",
    entries: [
      {
        q: "How do I search research and make an idea from a result?",
        a: "Open **Research**. The box at the top searches what Publisher already holds for this workspace. It never searches YouTube or the web when you type — **Intel** does that, and indexes what it finds.\n\n· **Look in** — four places, each a chip with its count: **Channels you track** (videos Intel indexed from channels on a Competitors list), **Other indexed channels**, **Saved sources** (pages, threads, files and reports saved in a channel's research library) and **Your bookmarks**. Press a chip to turn a place off or on. A workspace with no channel of its own has two: indexed channels and bookmarks.\n· **Before you type**, the list is what is worth starting from: videos that beat their channel's average by 2× or more, your bookmarks and the saved sources.\n· **Narrow and order** — long-form or Shorts; biggest outlier, most views or newest; and under **More filters** one Topic (each with how many results it has) and the channel's subscribers. A figure nobody measured sorts last, never as a zero. The whole view is in the address, so a search can be linked.\n· **Press a result** and it opens beside the list: its measured figures — views, views an hour, outlier, the channel's subscribers, a dash where nothing was measured — what is known about it, and links to YouTube, its Intel page or the saved source. **Bookmark** keeps a video; **Track this channel** adds its channel to the active channel's Competitors.\n· **Make an idea** is the one main button. Under the facts sit the idea's title (the original, your own words, or for a video **Remix the title for the Topic**), its format — an article, a social post, or a video on a channel while the video studio is shown — and its Topic, already picked when one matches by keyword. The idea lands on the Ideas board as *discovered*, keeps its link to the video or the source, and you stay in the search. A result already made into an idea says so.\n\nViewers can search and read; only editors and admins make ideas, bookmark from this page or track a channel.",
        links: [{ label: "Research →", href: "/research" }, { label: "Intel →", href: "/intel" }],
        tags: ["research", "search", "make an idea", "outlier", "saved sources", "bookmarks", "look in", "topic", "filters", "sort", "track this channel", "remix"],
      },
      {
        q: "How do I track competitor channels, and what does the Competitors table show?",
        a: "Open **Research**, then the **Competitors** tab (it appears once a video channel is active). It is one table of the channels that channel tracks.\n\n· **Track a channel** — the one main button. It opens a search: a name or a topic searches YouTube (100 units of a daily allowance workspaces may share; the same search is kept for 24 hours), and an exact @handle, channel link or channel id is a single lookup. Press **Track** on a result. Publisher reads the channel's figures and its latest 8 uploads at once, so its row is filled in, Research can search its videos, and it joins the weekly re-read.\n· **The columns** — **Subscribers** and **Uploads a week** as last read; **Average views**, the mean over the uploads in the last read; **Outliers, 30 days**, how many of the read uploads published in the last 30 days reached 2× or more of the channel's own average for their format, with at least 1,000 views; **Last upload**; and **Matches your Topic**, the Topics its titles match by keyword.\n· **A dash** is a figure nobody measured, never a zero — point at it for the reason. A channel tracked before tracking read anything says *not read yet* and shows only the subscriber count from the day it was tracked: press **Read its uploads** on its row.\n· **Filter this list** and the order (most outliers, most subscribers, name) are kept in the address, so a filtered list survives a reload.\n· **Its videos** opens the channel in Intel. **Remove** stops tracking it — what Intel read is kept — and offers **Track it again**.\n\nViewers see the table and can filter and sort it; tracking, reading and removing are for editors and admins.",
        links: [{ label: "Research →", href: "/research" }, { label: "Intel →", href: "/intel" }],
        tags: ["competitors", "track a channel", "tracked channels", "outliers", "average views", "uploads a week", "read its uploads", "not read yet", "remove", "track it again", "youtube search"],
      },
      {
        q: "How do Intel and Bookmarks work?",
        a: "**Intel** (a tab of Research) searches the channels and videos indexed in this workspace — never YouTube itself as you type.\n\n· **One search line** — the box and **Search**. **Filters** fold under it (subscribers from and to, long-form or Shorts, a language) and stay open while one is set; **Clear filters** empties them.\n· **Nothing searched** — the outlier videos published in the last 30 days, the most frequent uploaders and the niches with the most channels, then everything indexed.\n· **The list** — chips **Videos** and **Channels** with their counts; a query that names channels (\"cooking channels\") starts on Channels. A row opens its page; the bookmark beside it keeps it for the whole workspace, and pressing it again takes it off.\n· **A search with no match** offers to pull from YouTube: an @handle is indexed directly, any other phrase searches YouTube and indexes what comes back — that button is then the filled one.\n\n**Bookmarks** (the tab beside Intel) lists what the workspace kept: chips **All**, **Videos**, **Channels**, and the one you press opens beside the list (the first, while you have pressed none). A video offers **Make it an idea** to editors; a channel keeps tags and notes (**Save**); anyone can **Remove** it, and **Open in Intel** shows its page.",
        links: [{ label: "Intel →", href: "/intel" }, { label: "Bookmarks →", href: "/intel/bookmarks" }],
        tags: ["intel", "bookmarks", "search", "filters", "outliers", "index", "youtube", "channels", "videos", "make it an idea", "notes", "tags"],
      },
      {
        q: "Where does research get its live material — and what leaves the app?",
        a: "From **live sources**, built on the open-source Agent-Reach toolkit: any page read as clean text (Jina Reader, then Exa, then this server's own fetch), **Reddit threads** with their comments (found with a site search and read through Exa — Reddit refuses anonymous reads), **public social posts** on Threads, Quora, Hacker News, Bluesky, LinkedIn, Medium, YouTube and Pinterest (found the same way, no login), **GitHub** repositories and issues, and **YouTube captions** (read without a key). Without a Tavily or Serper key, web search uses Exa as well, at its free limit.\n\nOnly the link or the search words go to those services — never anything private. A workspace admin can turn the free ones off, or add Exa, Jina and GitHub keys for higher limits, under **Settings → Keys → Live sources**; the same card shows which source last worked and which last failed (and why). X, Instagram, TikTok, Facebook and anyone's LinkedIn feed are not offered: searching them needs their paid APIs or someone's own sign-in, and a shared server must never hold a person's login.",
        tags: ["reach", "agent-reach", "sources", "jina", "exa", "reddit", "social", "threads", "linkedin", "quora", "hacker news", "bluesky", "github", "captions", "transcript"],
        links: [{ label: "Live sources →", href: "/admin/api-keys#reach" }],
      },
      {
        q: "How do I add a page, video, Reddit thread, social post or GitHub repo to research?",
        a: "Open **Research**, then **Deep research** (a channel's own **Research** tab is the same page), open **Saved links and files** in the column beside the report, and paste the link into **Add a link**. It's read with the source made for it — a page as clean text, a **YouTube video by its captions**, a Reddit thread with its comments, a public social post (Threads, LinkedIn, Quora, Hacker News, Bluesky, Medium) by its text, a GitHub repository by its README or an issue with its comments — and kept in the library, where the assistant and the script tools can use it; once read, it opens in the page. A link that can't be read is refused with the reason (a site that blocks servers, a video without captions), never saved empty. A saved link sits in the channel's library beside the reports: it is never added to a report that is already written.\n\n**Deep research** reads its top results in full rather than their snippets while **Whole pages, not just summaries** is ticked under **What it reads**; **Reddit threads** adds threads as numbered sources and a *What people are saying* section; **Public social posts** adds posts from Threads, Quora, Hacker News, Bluesky, LinkedIn, Medium, YouTube and Pinterest the same way, each tagged with its platform. Any source it couldn't reach is named at the foot of the report.",
        tags: ["research", "add link", "youtube", "transcript", "reddit", "social", "social posts", "github", "deep research", "saved links and files"],
      },
      {
        q: "How do I run deep research, and what does a report's page show?",
        a: "Open **Research**, then the **Deep research** tab (it appears once a video channel is active; a channel's own **Research** tab is the same page). It opens on the channel's newest report.\n\n· **Ask** — type a question in the line at the top, pick a depth and press **Run deep research**. **What it reads** holds four ticks: whole pages rather than search summaries, Reddit threads, public social posts, and competitor video titles for context. **Suggest a question** drafts one for you to accept or discard. A run is one request: the page says it is researching, and the report opens when it has been saved. A run that fails (the web search or the AI didn't answer) saves nothing, says why, and puts your question back in the box.\n· **The report** — fills the page. The line under its title says how many sources it was given and how many of them were read in full, when it finished, how long it is, and who wrote it. Anything it couldn't reach is named at its foot.\n· **Sources it was given** — the column beside the report (below it on a phone). It folds, and shows seven rows before **Show all**. Each row has the source's number, its title, its site and whether it was read in full, and opens in a new tab. In a report written from 5 Dec 2026 on, a **[3]** in the text is a link: press it and source 3 is marked in the column, and the page stays where you were reading. On a phone the page goes to the source, and **Back to the text** returns you. Reports saved before that did not keep each source's number, so their [n] marks stay plain and the column says so.\n· **Ideas this report suggests** — read from the report's own *Suggested angles* list, never asked of a model again, so it costs nothing. Each has a tick; the main button, **Make ideas from this report**, counts the ticks and adds those to **Ideas** as discovered video ideas on this channel. One the channel already has says **Already an idea**. A report with no such list says so and offers nothing.\n· **Ask again** puts the report's question back in the box; nothing runs until you press the button. **Star** keeps a report or a source for every script on the channel. **Delete** asks first and can't be undone; ideas already made from the report stay.\n· **Earlier reports** and **Saved links and files** fold in the same column. Press one and it opens in the page.\n\nViewers read all of it. Asking, starring, deleting, adding a link and making ideas are for editors and admins.\n\nNot shown, because nothing stores it: the depth a report was run at.",
        links: [{ label: "Research →", href: "/research" }, { label: "Ideas →", href: "/ideas" }],
        tags: ["deep research", "research", "report", "sources", "citations", "make ideas", "suggested angles", "already an idea", "ask again", "star", "earlier reports", "run deep research"],
      },
      {
        q: "Why do some ideas say \"3 sources\"?",
        a: "Idea discovery **listens before it writes** — for articles, social posts and videos alike: it looks at what people are discussing about the Topic, or a video channel's niche — Reddit threads, public social posts on Threads, Quora, Hacker News, Bluesky, LinkedIn, Medium, YouTube and Pinterest, and the web — gives those to the model as numbered, quoted material, and each idea names the discussions it answers. Those links stay on the idea — **Drawn from** on its page, each tagged with where it came from, and the *N sources* chip on the board — so you can check the real question behind it before approving. An idea with no chip wasn't drawn from anything live. Turn it off under **Settings → Keys → Live sources** (ideas then come from the company profile, Topics, keywords and competitors' videos only).",
        tags: ["ideas", "discovery", "sources", "evidence", "reddit", "social", "video", "grounded"],
        links: [{ label: "Ideas board →", href: "/ideas" }],
      },
      {
        q: "What does outlier score mean?",
        a: "A video's views ÷ the average views of up to 10 surrounding videos on the same channel. Severity bands: **≥5x exceptional** (red), **2-5x strong** (amber), **1-2x average** (blue), **<1x under** (grey).\n\nNext to it, **views per hour** (`/hr`) is the video's views ÷ the hours since it was published, measured when Intel read its views — the pace it moves at, so a week-old video at 40/hr and a three-year-old one at 40/hr are equally fast even though their totals differ enormously. It is one lifetime average, not a 48-hour pulse; the figure is fixed at index time, the same as the view count. Search rows, trending cards, channel pages (sortable by it), video pages and the Research overview show it; `vph:>100` filters the Intel search; a dash means it couldn't be measured.",
        tags: ["outlier", "score", "views per hour", "vph"],
      },
      {
        q: "Can I use advanced search syntax?",
        a: "Yes. Paste tokens like `subs:>100k subs:<1m velocity:>5 engagement:>0.05 views:>1m format:short lang:en` directly in **Intel's** search box. Tokens are extracted and merged with the visible filter inputs. Research's own search box matches words only; its filters are the chips and **More filters**.",
        tags: ["search", "advanced", "syntax"],
      },
      {
        q: "I searched a handle and got no results.",
        a: "If the handle starts with `@` and we don't have it indexed yet, an **Auto-index** button appears in the empty state. One click fetches the channel + 8 videos and adds them to Intel for everyone.",
        tags: ["index", "auto-index"],
      },
      {
        q: "How do I chat about a specific channel or video?",
        a: "Open the channel or video in Intel → **Ask about this channel** / **Ask about this video**. It opens the assistant with the entity in the opening message; the assistant reads its stats, outliers and (for a video) the transcript, thinks it through with you — hook, structure, remix angles — and can **turn the conversation into a script** on the canvas. Paste any YouTube or web link straight into the assistant for the same treatment; the paperclip attaches a file as research on your channel.\n\nThe old Research → Chat tab was folded into the assistant on 2026-09-09; its conversations moved into your assistant history.",
        tags: ["chat", "intel"],
      },
    ],
  },
  {
    id: "publishing",
    label: "Publishing",
    color: "var(--green)",
    soft: "var(--green-soft)",
    entries: [
      {
        q: "How do I export a finished script?",
        a: "Open the script → **Publish** at the top (the filled button once the script has words). The Publish page has Copy to clipboard, Download .docx (real Word file), Download .pdf, and Teleprompter (full-screen play/pause/speed reader).",
        tags: ["export", "docx", "pdf", "teleprompter"],
      },
      {
        q: "Can it write my YouTube description, tags, social posts?",
        a: "Yes. On the Publish page, **Titles & metadata** generates titles, hooks, description, and tags. **Promo / cross-post** generates Twitter thread, LinkedIn post, Instagram caption, newsletter section, blog adaptation, and shot list. Each has its own Copy button.",
        tags: ["promo", "description", "tags", "social"],
      },
      {
        q: "Why does my script say a statement has no source?",
        a: "Because the script states a figure, a study, a quotation or a customer's result, and nobody gave its writer that. Publisher looks on **Brand**, in your experts' answers, in the channel's description and memory, and in the script's plan and sources. The title and the outline don't count: the AI often wrote those. For each one, press **It's fine** when it's true and may be said, or **Say it without this** and the AI rewrites that one sentence. The script as it was stays under **Versions**. A true figure about your own company belongs on **Brand**: no script lists it then. Until you decide, the posts, the description, the blog version and the Shorts made from the script leave the statement out. The exports and the teleprompter show the script as it is. A title that states one is listed before there is a script too, so you can settle it before the agent writes on it.",
        links: [{ label: "Open Video", href: "/studio" }, { label: "Open Brand", href: "/brand#different" }],
        tags: ["script", "figure", "number", "source", "made up", "claim", "statement", "film"],
      },
      {
        q: "How do I get YouTube chapter timestamps?",
        a: "Publish page → **YouTube chapter markers** section → **Generate chapters**. Returns `MM:SS Title` lines you can paste into your YouTube description.",
        tags: ["chapters", "timestamps"],
      },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    color: "var(--indigo)",
    soft: "var(--indigo-soft)",
    entries: [
      {
        q: "What's in the Reports section?",
        a: "Ten stock reports — Traffic overview, Content performance, Keyword rankings, Pipeline velocity, Autopilot operations, Editorial compliance, Voice & motifs, Social distribution, Video production, and Content audit — plus any custom reports you build. Every number is a real row from your workspace; blocks without data say so instead of drawing a curve.",
        links: [{ label: "Open Reports →", href: "/reports" }],
        tags: ["reports", "analytics", "hub"],
      },
      {
        q: "How do I customize a report?",
        a: "Open any report → **Customize**. Add or remove blocks from the block library (KPI row, trend charts, movers, tables, compliance, and more), reorder them with the arrows, and rename the report. Customizations are saved per workspace. Stock reports keep a **Reset to stock default** button; custom reports can be deleted.\n\nThe **4w / 8w / 12w** chips change the range for your view only, and every block that has a window follows it (blocks about now say so — \"right now\", \"today\"). The PDF downloads at the range on screen. An editor can press **Make 8w the default** to change the range the report opens at for everyone, which its emails also use.",
        tags: ["customize", "blocks", "reorder"],
      },
      {
        q: "Can I export a report for a client?",
        a: "Yes — every report has a **PDF** button. The export contains the same real numbers as the screen, with a data note explaining coverage. What the screen draws as bars or a table, the PDF writes out in words and numbers, and anything not measured says so.",
        tags: ["pdf", "export", "client"],
      },
      {
        q: "Can a report be emailed to a client every week or month?",
        a: "Yes — open the report and use **Email this report on a schedule**: weekly on a day, or monthly on a date (1–28), at an hour on this workspace's clock (its posting time zone), to people you tick. The email is the report itself — the same numbers as the PDF — with links to open the report and download the PDF. It goes out from this workspace's connected mailbox, like the morning digest.\n\n· **Who can get it:** members of this workspace, and clients who have an email on **Settings → Clients** (they need no account). Ticking a client also puts the report on their page, and their email links there. Someone who leaves the workspace, a client you remove, or one whose report you untick stops getting it at once.\n· **Send now** sends it straight away, **Pause** stops it, **Change** edits the day, time or people, **Remove** deletes the schedule.\n· Each schedule says what its last send did. With no mailbox connected it says **not delivered** — it never claims to have sent. If the app was down at the time, a send more than a day and a half late is skipped and says so.\n· Admins set schedules up; everyone can see them.",
        links: [{ label: "Reports →", href: "/reports" }],
        tags: ["report", "schedule", "email", "client", "weekly", "monthly", "pdf", "viewer"],
      },
      {
        q: "Can a client see a report without an account?",
        a: "Yes — on the report, **Share a read-only link** (admins): give it a label (who it's for) and how long it stays open (7, 30 or 90 days), then copy the link. Whoever opens it sees **this report only**, every section written out in words and numbers, read-only, in your brand colour and logo (Brand → set the primary colour and logo), with a **PDF** to download. The list shows how often each link was opened; **Turn off** closes one at once, and it closes by itself on its date. A link that's off or expired just says it doesn't open.\n\nFor a client who reads several reports, or also approves posts, give them one page instead: Settings → Clients.\n\nReport PDFs — shared or downloaded in the app — have a cover page with your logo, your colour, page numbers, and a font that prints accented and non-Latin names.",
        links: [{ label: "Reports →", href: "/reports" }],
        tags: ["share", "link", "client", "read-only", "white label", "pdf", "logo", "brand"],
      },
      {
        q: "How do I build my own report?",
        a: "Reports → **New custom report** → name it. It starts with a KPI row; open **Customize** to add any blocks from the library in any order. It then appears in the hub alongside the stock ten.",
        tags: ["custom report", "builder"],
      },
    ],
  },
  {
    id: "blog",
    label: "Blog workspace",
    color: "var(--rose)",
    soft: "var(--rose-soft)",
    entries: [
      {
        q: "Where did the Blog section go?",
        a: "There isn't one any more - the blog pages were split across the stages that own them, and each kept its URL.\n\n**Articles** are a stage of their own on the rail; the list of them is **Articles → All articles** (`/blog`), one page with a **Board / List** toggle: the board is the four-column pipeline, the list is every article newest-edit-first with its unverified-citation count. Cards open the editor either way.\n\nThe rest moved to the stage that matches the work: **Ideas** owns the idea board, Keywords and Experts; **Articles** also holds the content **Audit**, **Website** and the **Calendar**; **Measure** owns **Article analytics** and the monthly **Article report**; **Brand** owns the 7 Motifs (Tone & motifs) and who the company is; **Settings** owns Automation and every operator page that used to sit under its own menu.\n\nNothing was deleted and no link broke - `/blog/board` opens the list view, and the old Blog tab-strip URLs all still resolve.",
        links: [{ label: "Open Articles →", href: "/blog" }, { label: "The list view →", href: "/blog?view=list" }],
        tags: ["blog", "workspace", "tabs", "kanban", "articles", "board", "list"],
      },
      {
        q: "How does the post editor work now?",
        a: "The editor is split into five tabs — **Write** (title, motif blend, body, versions), **Optimize** (publish prep, internal links, gaps, E-E-A-T), **Assets** (the featured + OG images the publish gate requires), **Distribute** (schedule, WordPress, social variants, video package), and **Review** (checks, citations, comments, reviewer). The **Gates** sidebar on the right shows the publish contract from every tab — if something is blocking, it tells you where.",
        tags: ["editor", "tabs", "gates"],
      },
      {
        q: "How do I find a source for a claim?",
        a: "Press **Find a source** beside the claim, in the **Inbox** or under **Citations** in the article's Review group. Publisher searches the web, reads up to six pages, and shows what each says about the claim, in up to a minute:\n\n· **Backs it**: the passage says the whole claim, its figures included.\n· **Backs part of it**: something close, or a figure is missing. Read it before you use it.\n· **Says something different**: check your sentence; this page can't be used.\n\nEach shows the exact words from the page, so you can judge without opening it. **Use this page** links it after the sentence and marks the claim verified. Nothing is chosen for you. You can still paste your own address.\n\nForums, social networks and your own site are left out. If nothing backs the claim, reword the sentence or press **Drop the claim**. To check a sentence that has no marker, add it under **Add a claim to verify** first. Elsie can look too: ask her to find a source for a claim.",
        tags: ["find a source", "citation", "claim", "needs source", "reference", "evidence", "verify", "fact check"],
        links: [{ label: "Open the Inbox →", href: "/inbox" }],
      },
      {
        q: "Why can't I publish a post?",
        a: "Look at **Before it goes out** on the article: publishing is blocked until every required check passes — SEO meta present, all citations verified, no [NEEDS SOURCE] markers, descriptive link text, and (by default) an approved featured image + branded OG image at your workspace dimensions. Each failing check has **Fix**, which opens the place you fix it. Admins can relax the image requirement under Brand → Tone & motifs → Asset policy.\n\nAn admin can override the checks, with one exception: an article with a **[NEEDS SOURCE]** marker still in its text is never published, because readers would see the marker. It waits at final approval, its page, the Inbox and Articles → Overview say so, and the articles behind it go out as usual. Give the marked sentence a source, or press **Drop the claim**, in the Inbox.\n\nThe **focus keyword** must be in the title or the meta title. It can hold several phrases separated by commas: any one of them in the title or meta title is enough, and the check says which it found.",
        tags: ["publish", "blocked", "gates", "images", "citations", "focus keyword"],
      },
      {
        q: "Where do the search volumes on the keyword page come from?",
        a: "From a **search-data provider** you connect under **Settings → Keys**: **DataForSEO** (login:password; Google Ads volume, up to 1,000 phrases a refresh) or **Keywords Everywhere** (an API key; one credit per phrase). With a key in place, **Refresh volumes** (under **More** on Ideas → Keywords) fetches monthly volume, a 12-month trend, competition (0–100) and CPC for every active keyword, for the country you pick; a newly added or AI-discovered keyword is looked up on the spot. Without a key the columns show a dash — the app never invents a number, and intent/cluster labels stay AI-classified either way. The assistant can run the same refresh (`refresh_keyword_volumes`) and reads the numbers back in `list_keywords`.",
        links: [{ label: "Keywords →", href: "/blog/keywords" }, { label: "API keys →", href: "/admin/api-keys" }],
        tags: ["keywords", "search volume", "dataforseo", "keywords everywhere", "competition", "cpc", "seo"],
      },
      {
        q: "Why does the OG image carry a dark pill with my logo — and why is there no text in the picture itself?",
        a: "Because the app puts the brand on the image, not the AI. Image models cannot spell a name they were only told — for weeks every branded render came back with a lockup for a company that does not exist — so since 2026-09-16 the model paints a **text-free** scene and the app composites the real lockup afterwards: your workspace logo (when it is at least 96px) and your workspace name in clean type, bottom-left, on a translucent pill. The Open Graph image always gets it; the featured image only when **Brand → Asset policy → brand in body images** is on. The reviewer knows that pill is ours and rejects any *other* lettering the model painted. If the composite ever fails (no logo file, a bad image), the OG lands **unbranded** and the publish gate holds it rather than pretending — regenerate it, or tick *branded* on the card if you have added the mark yourself. To change the mark, upload a logo under Settings → Workspace (200px or larger works best).",
        links: [{ label: "Brand & asset policy →", href: "/blog/brand" }],
        tags: ["og image", "lockup", "logo", "branded", "images", "gate"],
      },
      {
        q: "How do I know a shared article shows the right picture?",
        a: "Publishing puts the OG image in the site's media library and hands it to your SEO plugin, then **reads the live article page** and checks the tags Facebook, LinkedIn and X use for the share card: **og:image** (is it the image we uploaded?), **og:url** (does it point at the article?) and **twitter:card** (the large-image card). The result is under **On the live page** in the article's Results group, and the Website page sums up the last one. A missing tag usually means the SEO plugin isn't printing it (or isn't installed); a different image usually means another plugin or a page cache — clear the cache, then press **Check the live page** to read it again. Only the connected site's own pages are read.",
        links: [{ label: "Website →", href: "/website" }],
        tags: ["og image", "share card", "open graph", "twitter card", "facebook", "linkedin", "preview", "seo plugin"],
      },
      {
        q: "What are the 7 Motifs?",
        a: "The tone engine. Each motif (Visionary, Competitive, Succinct, Sincere, Exclusive, Social, Informative) is an editable, versioned style directive that steers every generation. Pick a single motif or a weighted blend per post — the strongest weight sets structure and voice, the rest color the intro and CTA. Configure them under **Brand → Tone & motifs**: its chips show one part at a time — **The 7 Motifs** (each opens to its wording and history), **Motif defaults** by tier and audience, **Per network**, the **Brand kit** and **Article headings** — each with its own Save.",
        links: [{ label: "Tone & motifs →", href: "/blog/brand" }],
        tags: ["motifs", "tone", "voice", "brand"],
      },
      {
        q: "Can an article be written from a call, a document or my own notes?",
        a: "Yes. Press **New article**, type a title, and put what you have in the box under it: paste it, or press **Add a file** for a recording of a call, a Word document, a PDF, a text file or a call's captions (.vtt or .srt from Teams, Zoom or Meet). Then press **Create it and write the draft**. It takes up to three minutes, and the article opens with its text.\n\n· **Your facts come first.** The draft is built on your notes, and general knowledge only fills gaps. A figure or example that stands in the notes needs no other source, so fewer statements wait for one. What the notes don't say is still checked.\n· **For an article you already have,** unfold **Your notes** under its text. **Save and write the draft again from them** replaces the text, and the text as it was stays under **Versions**. Or save the notes only: **Look in our pages and documents** then reads them too when the article has open questions.\n· **Names stay out.** Only your editors see the notes. The writer is told to name no person or customer from them, unless the notes say that it may. If the article names someone who speaks in them, it isn't published, on any setting, until you take the name out or write in the notes that it may be used (\"You may name Ada Baker\"). An admin can override that. Other names that are in both are listed there for you to check.\n· **Answers from your notes stay here.** Words found in them for an open question are used in this article only. They don't go to the Experts profile.\n· **Spoken figures count:** \"twelve percent\" in a transcript backs \"12%\" in the article.\n· **Tell it what you want** in the same box, such as the angle or what to leave out.\n· **Up to about 17,000 words,** or two hours of talk. Times and cue numbers in a transcript are taken out. A scanned PDF has no words to copy, so paste its text instead. The file itself isn't kept.",
        links: [{ label: "New article →", href: "/publish?new=1" }],
        tags: ["notes", "transcript", "call", "meeting", "recording", "interview", "document", "word", "pdf", "teams", "zoom", "own material", "write from"],
      },
      {
        q: "Can Publisher write down a recording of a call?",
        a: "Yes, for an article. Press **Add a file** under **New article**, or under **Your notes** on an article you already have, and choose the recording: a voice memo from your phone, or the video Teams or Zoom saved. Publisher puts what is said in the box, word for word. Stay on the page until it is there; an hour takes a few minutes.\n\n· **Check names and figures before you save.** AI writes the words down and can mishear. What stands in the notes counts as your own word and needs no other source. A word it couldn't make out is marked [unclear].\n· **It doesn't say who spoke.** Each time another person speaks, a new line begins.\n· **An idea when questions are waiting:** read an article's open questions aloud to a colleague, record the answers on your phone and press **Add a recording** above the questions. Each answer comes into its own box.\n· **Up to two hours and 500 MB,** as MP3, M4A, WAV, MP4, MOV and most others. For a bigger video, save only its sound.\n· **The recording isn't kept.** Its sound goes to Google to be written down, on your workspace's Google key, and the file is then removed. Ask the people in a call before you record them.\n· It needs a Google key (Settings → Keys), and it uses a little of that account's AI credit.",
        links: [{ label: "New article →", href: "/publish?new=1" }, { label: "Questions waiting →", href: "/inbox?only=questions" }],
        tags: ["recording", "record", "transcribe", "transcription", "audio", "voice memo", "video", "mp3", "m4a", "mp4", "meeting", "call", "teams", "zoom", "speech to text", "speak", "dictate"],
      },
      {
        q: "How do I make a Spanish version of an article?",
        a: "Open the article, unfold **Another language** under the text, pick the language and press **Make it**. A few minutes later there is a new article with the same text, search titles, keywords, checked sources and pictures, and you get a notice that it is ready to read. The original doesn't change.\n\n· **It waits for you.** The new article stays in Drafting, on every setting including full autonomy, until someone presses **Send to review**. Have a person who knows the language read it first.\n· Figures that are in the original and weren't found in the new text are listed at the top, to check.\n· A **[NEEDS SOURCE]** marker comes across with its claim, so it still has to be sourced.\n· If the headings, links or markers don't come through whole, nothing is made and the card says why.\n· Each language is made once. When the original changes later, its versions say so; they aren't updated.\n· What you add to it later, such as an FAQ, a search title or a post about it, is written in its language.\n· A picture with words on it keeps the original's words.\n· On your website it is published as an ordinary article. If the site has a plugin for languages, link the two there.",
        links: [{ label: "Articles →", href: "/blog" }],
        tags: ["translate", "translation", "spanish", "version", "another language", "french", "portuguese"],
        movedFrom: ["team-admin"], // under Team & admin until 2026-12-31; its old link still opens it
      },
      {
        q: "Can Publisher write a newsletter email about an article?",
        a: "Yes. Open the article, unfold **Email to subscribers** under the text and press **Write the email**. Up to a minute later you have a choice of subject lines, the preview line an inbox shows after the subject, and a short email that leads to the article.\n\n· **Publisher doesn't send it.** When the article is live, press **Copy the email** and paste it into the tool that holds your list, such as Mailchimp, Constant Contact or HubSpot. That tool adds the greeting and the unsubscribe line.\n· **Change anything.** Your changes are saved when you leave the box, and the picture beside it shows how the email looks.\n· **Write a new one** replaces it; **Put the last one back** undoes that.\n· It uses only what the article says. A claim marked **[NEEDS SOURCE]** is left out, and a figure that isn't in the article is listed for you to check.\n· If the article changes later, the card says so. The email isn't changed by itself.\n· The link is tagged, so Google Analytics counts those visits as email. The card and the article's **Results** say how many came.\n· It is written in the article's language. The brand rules check doesn't read it, so read it yourself before you send it.",
        links: [{ label: "Articles →", href: "/blog" }],
        tags: ["newsletter", "email", "subscribers", "mailing list", "mailchimp", "constant contact", "hubspot", "subject line"],
        movedFrom: ["team-admin"], // under Team & admin until 2026-12-31; its old link still opens it
      },
      {
        q: "Can Publisher make a carousel from an article?",
        a: "Yes. Open the article, unfold **Slides to swipe** under the text and press **Write the slides**. Up to a minute later you have a cover, the main points one to a slide, and the words that go above them in the post. They are drawn with the logo, colours and address from **Brand**.\n\n· **Change anything.** Type in a slide's boxes, move it with the arrows, take it out, or add one: 3 to 10 slides. Changes are saved when you leave the box. Press a slide to see it full size.\n· **Make a draft post** puts them in one post for your connected accounts and opens it. Nothing is sent until you choose when. LinkedIn gets a PDF people swipe through; Instagram, Facebook and Threads get pictures.\n· **What is left out is named.** X and Bluesky take 4 pictures in a post, so they are left out when there are more slides; YouTube takes only videos.\n· **Link.** Once the article is live, its address goes under the words, except on Instagram. Before that there is no link.\n· **Download the PDF** gives you the file, for an email or a meeting.\n· They use only what the article says. A claim marked **[NEEDS SOURCE]** is left out, and a figure that isn't in the article is listed for you to check.\n· A post keeps the slides it was made from. If you change them later, make a new draft and delete the earlier one.\n· Slides can't be drawn in every alphabet: for a language such as Chinese or Arabic the card says so and makes nothing.",
        links: [{ label: "Articles →", href: "/blog" }],
        tags: ["carousel", "slides", "swipe", "pdf", "linkedin document", "instagram carousel", "slideshow", "pictures", "infographic"],
      },
      {
        q: "Can Publisher turn an article into a video script?",
        a: "Yes. Open the article, unfold **Video script** under the text, pick a length of about 2, 4 or 8 minutes and press **Write the script**. A minute or two later there is a new script in **Video**, and the card links to it. A shorter article offers only the lengths it can fill. With more than one channel you also pick whose voice it is in.\n\n· **It uses only what the saved article says.** A claim marked **[NEEDS SOURCE]**, or a figure nobody has a source for, is left out. If the script still says something the article doesn't, its page lists the sentence for you to check.\n· **What to show** stands between the words, such as [B-roll: the front desk]. The script's **Shots** part lists them all.\n· **From there it is a script like any other.** Change the words, cut a Short from it, or read it from the teleprompter. Its page links back to the article.\n· The article doesn't change, and nothing is filmed or published.\n\nThe card shows only while the workspace uses Video and has a channel.",
        links: [{ label: "Articles →", href: "/blog" }, { label: "Video →", href: "/studio" }],
        tags: ["video", "script", "article to video", "youtube", "repurpose", "turn article into video", "blog to video"],
      },
    ],
  },
  {
    id: "videos",
    label: "Videos",
    color: "var(--purple)",
    soft: "var(--purple-soft)",
    entries: [
      {
        q: "How do video storyboards work?",
        a: "Packaging a published article (its **Going out** group, or autopilot) creates a 3-4 scene storyboard: each scene has a visual prompt, a duration, and on-screen text — scene 1 is the hook, the last is the CTA. Open any render on the Videos page to edit scenes before rendering. Rendering processes each scene through the provider; captions (SRT) are timed from the scene durations, so they always match the cut.",
        links: [{ label: "Videos →", href: "/videos" }],
        tags: ["storyboard", "scenes", "video"],
      },
      {
        q: "How do I switch from mock video to real video?",
        a: "Settings → **Keys** → *Media & video*: paste a Google key and set the **Video renderer** to Auto or Google. Real video is made by Google's **Gemini Omni Flash**, the model behind Google's Flow (Flow itself has no API, so this is how its engine reaches Publisher). Auto uses it whenever a key is present; Mock never spends. Real renders count against the daily cap shown on the Videos page, and outputs are kept in your storage because Google's links expire in ~2 days. Google retired the Veo models Publisher used before on 22 October 2026.",
        links: [{ label: "Settings → Keys →", href: "/admin/api-keys" }],
        tags: ["veo", "omni", "flow", "google", "provider", "mock", "cost"],
      },
      {
        q: "What will a video cost before I render it?",
        a: "Google bills per second of video, and a scene here is 4 to 15 seconds (10 at most when it starts on a picture). **Render now** first shows the board's total — the scenes it would pay for (finished clips aren't paid for again), their seconds, and the cost at the price per second the platform operator set on **Usage** — with this month's seconds so far and the budget. Only the second press renders. Without a price it shows seconds and says so: Publisher never guesses a price.\n\nAn admin can set a **monthly video budget in seconds** on Usage. Past it the engine renders nothing on its own (the Inbox says so); Render now still can, after showing the total. Each scene a real provider renders is counted; placeholder renders cost nothing.",
        links: [{ label: "Usage →", href: "/admin/usage#video-budget" }],
        tags: ["veo", "cost", "price", "budget", "render", "seconds"],
      },
      {
        q: "Can a video keep the same person or product in every scene, or start on a picture I choose?",
        a: "Yes, both, on a video's storyboard page while it's queued or failed. **Reference images** (up to six pictures of a person, character or product, uploaded or picked from Media) are sent with every scene so they look the same throughout. Google's Flow calls these ingredients. Changes apply to scenes not rendered yet. A scene's **Start / end picture** makes it begin exactly on one picture, and end on another if you add one. Such a scene is at most 10 seconds and uses its pictures instead of the reference images. Changing a scene's picture means it's rendered again. Videos come out vertical (9:16) for Reels, Shorts and TikTok.",
        links: [{ label: "Videos →", href: "/videos" }],
        tags: ["video", "reference", "ingredients", "flow", "character", "product", "first frame", "last frame", "reels", "shorts"],
      },
      {
        q: "Can I make a scene longer after it's rendered?",
        a: "Yes, once the video has finished. Under a scene, an admin opens **Extend this clip**, picks how much to add (4, 6, 8 or 10 seconds; a scene can run 30 seconds in all) and can say what happens next. Like **Render now**, it first shows the seconds and the cost at the operator's price, and only the second press spends anything. Google continues the clip from where it ends, and the longer clip replaces the old one. The video's length and captions follow, and a video with several scenes is stitched again. A clip can be extended again until it reaches 30 seconds. Clips made before 25 November 2026 can't be continued: render the scene again first. If Google can't continue a clip, the scene keeps its clip and says why.",
        links: [{ label: "Videos →", href: "/videos" }],
        tags: ["video", "extend", "longer", "continue", "flow", "scene", "seconds"],
      },
      {
        q: "Can Publisher upload a video to YouTube for me?",
        a: "Yes, from a project's page (admins): **Upload to YouTube** sends one of the project's own video files — a teleprompter take, a video Asset linked to it, or a finished storyboard cut of its script — to the workspace's connected channel, with a title, description (the script's publishing package and chapters fill it in), tags, who can see it, an optional publish time and a thumbnail. It shows a summary to say yes to first, uploads in the background in pieces (it resumes if interrupted, and Retry carries on), and links the project to the new video.\n\nTwo things YouTube decides: uploads from a Google Cloud project YouTube hasn't audited stay **private** whatever you choose, until the project passes YouTube's API audit; and a custom thumbnail needs a verified channel. Captions aren't sent — that needs a wider YouTube permission — so add the SRT in Studio.",
        links: [{ label: "Production →", href: "/production" }],
        tags: ["youtube", "upload", "publish", "video", "thumbnail"],
      },
      {
        q: "Can I test which thumbnail gets more clicks?",
        a: "Yes, on a project linked to its YouTube video (admins): **Thumbnail test** takes two or three of the project's images and puts each on the video for 3, 5, 7 or 14 days in turn. Each one is then scored by the **impressions and click-through rate YouTube reports for it** — those reports arrive about two days late, so the verdict comes a few days after the last thumbnail's turn. A winner is named only when the difference is clear on at least 1,000 impressions each, and it's put back on the video; otherwise it says there's no clear difference.\n\nThe thumbnails run one after another, not side by side, so a news day or a burst of recommendations can sway one turn — treat a small gap as a tie. Titles can't be tested: changing a title needs a wider YouTube permission than the channel granted. A channel needs to be verified to take custom thumbnails.",
        links: [{ label: "Production →", href: "/production" }],
        tags: ["youtube", "thumbnail", "a/b", "test", "ctr", "click-through"],
      },
      {
        q: "Why does the YouTube API key not give me my own channel's data?",
        a: "An API key only reads **public** data (search, public video/channel metadata) — that's the key under Settings → Keys, used for Intel lookups. Anything your channel *owns* — uploading, or your own view/watch-time analytics — requires **OAuth** consent, because Google won't let an arbitrary credential act on a channel. Connect that separately under Settings → **Analytics**. Both can be set up at once; they do different jobs.",
        links: [{ label: "Settings → Analytics →", href: "/admin/analytics" }],
        tags: ["youtube", "oauth", "api key", "channel", "upload"],
      },
      {
        q: "What's a branded short, and how is it different from a video package?",
        a: "A **branded short** is a 6-second vertical title card — your post's headline over this workspace's brand colours, name and footer — rendered on HeyGen's HyperFrames cloud (no Chrome/ffmpeg here; it's designed motion graphics, not generated footage). A **video package** is the AI-video route (Google's Gemini Omni Flash): an AI-generated multi-scene storyboard. Use branded shorts for exact, on-brand promos; use packages for generated video. The **Render branded short** button is in an article's Going out group once it's approved/published.",
        links: [{ label: "Settings → Keys →", href: "/admin/api-keys" }],
        tags: ["branded short", "hyperframes", "heygen", "title card"],
      },
      {
        q: "How do I enable branded shorts?",
        a: "Two ways to render. **Free (local):** run the app where Chrome is installed — it renders on this server with local Chrome + ffmpeg, no key, no cost. **Cloud:** paste a **HeyGen** key (Settings → Keys → *Media & video*; app.heygen.com → Settings → API) and it renders on HeyGen's HyperFrames cloud (pay-per-credit). It picks local automatically when Chrome is present, else cloud. Either way the short pulls its colours and footer from this workspace's **Brand** hub, falling back to the app's own coral tokens when unset. Finished MP4s are persisted to storage.",
        links: [{ label: "Brand hub →", href: "/brand" }, { label: "Settings → Keys →", href: "/admin/api-keys" }],
        tags: ["branded short", "heygen", "hyperframes", "brand", "cost"],
      },
      {
        q: "Can it generate a voiceover?",
        a: "Yes — the **Generate voiceover** button on a storyboard reads the scene texts as a narration script. With the mock TTS it stores that script as clearly-labeled text; paste an ElevenLabs key and switch the TTS provider (Settings → Keys) for real audio.",
        tags: ["voiceover", "tts", "elevenlabs", "audio"],
      },
      {
        q: "How do captions and the voice work on a video?",
        a: "On a video's page:\n\n· **Voice** — **Generate voiceover** reads either the **script** (just its spoken words — headings, [B-roll] notes and (pause) directions are left out) or the scene lines, in the **channel's own voice**: set it on the channel's page under **Scripts start from** → **Narration voice** (an ElevenLabs voice ID; blank uses the default voice). It needs ElevenLabs switched on under Settings → Keys; otherwise the narration is saved as text and says so.\n· **Captions** — with a real voiceover, **Time captions to the narration** makes captions that follow the voice word by word, a few words at a time. Without one they're timed from the scenes. Download them as **.srt** or **.vtt** for YouTube or any editor.\n· **Burned-in captions** — tick **Burn captions in** when you assemble (or re-assemble) the full video and they're drawn into the picture. If that ever fails, the cut is kept without them and the page says why.",
        links: [{ label: "Videos →", href: "/videos" }],
        tags: ["captions", "subtitles", "srt", "vtt", "burn in", "voice", "voiceover", "narration", "elevenlabs", "video"],
      },
      {
        q: "Can the script tell us what to film?",
        a: "Yes. Mark shots where they belong in the script — **[B-roll: the shop front at dawn]**, **[Shot: close on the dough]**, **[Cutaway: …]**, **[Insert: …]** or **[Graphic: …]** — and **Shots** (beside Plan and Script, above the words) lists them under the heading they sit in. **Put in Assets** saves them to Assets, linked to the script's project; when that project moves to **Recording** any new ones are added by themselves, and the **Film Queue** lists what's left to film, section by section. A shot counts as filmed once a file is attached to it in Assets. Nothing is invented: a section with no marker asks for nothing, and a shot you take out of the script is kept in Assets (it may already be filmed).",
        links: [{ label: "Film Queue →", href: "/production/film-queue" }],
        tags: ["shot list", "b-roll", "broll", "shots", "film queue", "assets", "script", "recording"],
      },
      {
        q: "Can I record myself reading the script?",
        a: "Yes — open the script's **Teleprompter** (from Publish) and press **Record** at the top. The browser asks for the camera and microphone first; a small self-view sits in the corner while the prompter scrolls. Press **Stop** and the take is saved as **Take 1, Take 2…** in **Assets**, linked to the script's project so the Edit Bay finds it. Takes up to 200 MB (record a long one in parts). Nothing is recorded until you press Record, and the camera is switched off when you stop. Editors and admins can record.",
        links: [{ label: "Assets →", href: "/production/assets" }],
        tags: ["record", "teleprompter", "camera", "take", "video", "webcam"],
      },
      {
        q: "Can I post a Trial reel on Instagram?",
        a: "Yes. A Trial reel is shown only to people who don't follow you, so you can try a video before your followers see it.\n\nAttach one video in **Compose** or the post editor, tick **Trial reel** on the Instagram card, and pick who shares it with your followers: **you, in the Instagram app**, or **Instagram, if it does well**. Untick it for a normal Reel.\n\n· It takes one video on its own. With a second file, a picture, or as a Story, the post is refused, because Instagram would otherwise show it to your followers.\n· The account needs at least 200 followers, says the service Publisher posts through. Instagram also refuses some accounts' trials for about a day. The post's page shows the reason; to send it as a normal Reel, duplicate the post and turn Trial reel off.\n· Instagram doesn't tell Publisher when a trial ends, so the post keeps the label **Trial reel**. A duplicate and an evergreen repost are trials too, until you turn it off.",
        links: [{ label: "Compose →", href: "/social/compose" }],
        tags: ["trial", "trial reel", "trial reels", "instagram", "reel", "non-followers", "followers", "test", "video"],
      },
      {
        q: "Can I post a video?",
        a: "Yes — in **Social posts → Compose**, **Add image or video** takes an MP4, MOV or WebM up to 60 MB (one post's files together can come to 60 MB; an image can be up to 15 MB), or pick one kept in **Media**, which holds videos too. YouTube needs a video, and so does a Facebook or Instagram **Reel**. The app reads each video's length and frame size when it's stored — Media shows them — and checks the networks' rules before anything goes: **X** takes one video on its own, up to 2:20. The previews play the video as it will be attached.\n\nA video made here goes in with one press: **Use in a post** sits beside a finished render (its page, or **⋯** on **Video → Renders**) and under a finished branded short (on Renders, or the article's **Going out** group). It keeps the video in **Media** — measured like any other — and opens Compose with it attached; for a Reel, choose **Reel** under Facebook, and Instagram makes a video a Reel by itself. A storyboard of several scenes needs **Assemble full video** first (the post takes the one file), and a video only at Google's or HeyGen's address — never stored here — can't be posted.",
        links: [{ label: "Compose →", href: "/social/compose" }, { label: "Media →", href: "/social/media" }, { label: "Renders →", href: "/videos" }],
        tags: ["video", "upload", "youtube", "reel", "mp4", "mov", "webm", "x", "media", "use in a post", "render", "branded short"],
      },
      {
        q: "Can Producer Studio send its videos here?",
        a: "Yes. In **Settings → API tokens**, an admin makes a token with **write** scope and pastes it, with this site's address, into Producer Studio's **Settings → Publisher**. Then **Send to Publisher** on a finished export in Producer (in Ready to post) sends it here with its words: the description as the post's text, and the caption Producer wrote for YouTube, TikTok, Instagram (also used for Facebook and Threads) and LinkedIn on those networks. Publisher fetches the video from Producer itself, only from Producer's own address, keeps it in **Media**, and makes a post to every connected account that **always waits on Approvals** for a person, whatever Require approval says. Sending the same export again opens the post already made. A video over 60 MB, the most any upload here takes, is refused with what to do: export it smaller. Producer's **Results** page then shows how each of them did: where the post stands, and each account's views, likes, comments and shares as Publisher reads them once a day. Producer can ask only about the videos it sent.",
        links: [{ label: "Approvals →", href: "/social/approvals" }, { label: "API tokens →", href: "/admin/api-tokens" }],
        tags: ["producer", "producer studio", "send to publisher", "video", "api", "token", "integration", "approval"],
      },
      {
        q: "Can I turn a long script into a Short?",
        a: "Yes — open the script and choose **More → Cut a Short**. The AI writes a 30–60 second vertical version from that script alone (no new facts or numbers): 75–150 spoken words with a hook and a call to action, saved as its own script beside the original (each links to the other), plus a 9:16 storyboard of 4–8 scenes in **Videos**. The storyboard renders like any other — with the video queue when video rendering is on (Settings → Automation), or with **Render now** — so check it before it spends anything. If no AI model answers, or what comes back is the wrong length, nothing is made and you're told why. The script needs at least 150 words.",
        links: [{ label: "Videos →", href: "/videos" }],
        tags: ["short", "shorts", "reels", "tiktok", "vertical", "cut", "script", "storyboard"],
      },
      {
        q: "How do I get ONE video file instead of separate scene clips?",
        a: "A multi-scene board renders one clip per scene. **Assemble full video** (on the storyboard page) stitches them with ffmpeg: every clip is scaled and padded onto one canvas for the render's aspect ratio, then concatenated in scene order. If a real voiceover exists it replaces the soundtrack over the whole cut. Assembly runs automatically as soon as a multi-scene render finishes, and it's re-runnable — do that after regenerating a voiceover. It costs no provider money, only CPU. Captions stay a separate SRT file; they are not burned in.",
        links: [{ label: "Videos →", href: "/videos" }],
        tags: ["assemble", "ffmpeg", "stitch", "concat", "full video", "download"],
      },
      {
        q: "Where are uploads, voiceovers and renders stored?",
        a: "Settings → **Keys** → *Storage*. **Local disk** is the dev default, but on Railway the disk is wiped on every redeploy — files don't survive. **Google Drive** keeps them durably: create a service account, share a Drive folder with it as Editor, paste both in, and the app runs a real write test before switching. Files stay private — they're streamed only to signed-in members, never public-by-link. Note: on a free personal Drive, uploads count against the *service account's own* 15 GB quota (shown live on the Storage card); a Workspace Shared Drive pools quota instead.",
        links: [{ label: "Settings → Keys →", href: "/admin/api-keys" }],
        tags: ["storage", "gdrive", "google drive", "uploads", "railway", "persistence"],
      },
      {
        q: "How is the Renders page laid out?",
        a: "**Video → Renders** lists every render, newest first, with chips by status — All, Rendering, Waiting, Failed, Done — and today's renders against the daily cap beside the provider. Each render has one button for what it needs next: **Retry** when it failed (editors), **Render now** while it waits (admins — it shows the cost first), **Watch** once it's done (the cut opens under its row), otherwise **Storyboard**. **⋯** holds the rest: open the storyboard, **Use in a post** once it's finished as one stored file (editors — it keeps the video in Media and opens Compose with it attached), **Cancel** a render that is waiting or running, the **Topic**, and **Delete** (admins). The **Branded short** form is folded at the foot; a finished short has **Use in a post** under it too.",
        links: [{ label: "Renders →", href: "/videos" }],
        tags: ["renders", "watch", "storyboard", "retry", "render now", "cancel"],
      },
      {
        q: "A render failed — now what?",
        a: "The error is shown on the render (quota, key, or provider issues are the usual causes). An editor presses **Retry** — the failed render's one button on **Renders** — to re-queue it; the daily cap still applies. Scenes that completed before a mid-storyboard failure are kept.",
        tags: ["retry", "failed", "render"],
      },
    ],
  },
  {
    id: "production",
    label: "Production",
    color: "var(--teal)",
    soft: "var(--teal-soft)",
    entries: [
      {
        q: "How do I turn a script into a tracked project?",
        a: "On any script, choose **More → Track in production** at the top. Creates a Content Project, drops you on the board, and links the project to the script.",
        tags: ["promote", "project"],
      },
      {
        q: "How does the Production board work?",
        a: "**Video → Production** opens the board: six columns, Idea to Published, and a line saying how many videos are tracked and how many are being recorded, edited and scheduled. Production's other pages — Writer's Room, Film Queue, Edit Bay, Calendar, Tasks, Assets, Swipes and Wiki — are the second row of tabs under it, and each reads the same way: a line with the page's name and at most one filled button, chips that pick what is shown, and on Writer's Room and Film Queue the project you press opens beside the list with its one next step.\n\nOn each card, **Move to** the next stage is its button (editors); **⋯** holds **Open the project**, the **Topic** and **Delete**. **New project** at the top opens the quick-add — a working title, the channel and a Topic — and the project starts in Idea. A viewer reads the board.",
        links: [{ label: "Production →", href: "/production" }],
        tags: ["board", "kanban", "move", "stage", "new project"],
      },
      {
        q: "Where do I see what's being filmed today?",
        a: "Production → **Film Queue**. Projects being recorded are grouped by shoot day (soonest first, then the ones with no day), each with how many shots are left to film. Press one and its shot list opens beside the list, with **Move to Edit Bay** for editors once it's filmed. **Mine** shows only the projects you're on.",
        tags: ["film queue", "shoot day"],
      },
      {
        q: "How do team members get assigned?",
        a: "Open a project from the board — its card's ⋯ → **Open the project**, or the card's **Upload N of 7** line (the title opens its script when it has one) → status + dates + roles + assignees can all be set there. Writer's Room, Film Queue and Tasks have chips **Everyone's · Mine** — Mine shows only what's assigned to you.",
        tags: ["assign", "team"],
      },
      {
        q: "How does the task board work?",
        a: "Production → **Tasks** is a drag-and-drop kanban (To do / In progress / Done); **New task** at the top opens the form (editors). Drag cards between columns, or use the dropdown on each card if you're on touch or keyboard. **In progress** carries a WIP limit — going over turns the counter red. Cards untouched for 3+ days get an amber \"stale\" spine, and overdue dates flag red. The capacity strip below shows open tasks per person.",
        links: [{ label: "Task board →", href: "/production/tasks" }],
        tags: ["tasks", "kanban", "drag", "wip", "capacity"],
      },
      {
        q: "What are auto-created tasks?",
        a: "Pipeline events become work items automatically: a draft parking at review creates a task for the reviewer (due in 2 days), a post reaching approval without its images creates one for the author, and a failed video render creates one for an admin. Each rule can be switched off, and duplicates are never created while an open task with the same title exists. Admins edit the rules (and the WIP limit) at the bottom of the Tasks page.",
        tags: ["auto tasks", "rules", "pipeline"],
      },
      {
        q: "Does the calendar show blog posts too?",
        a: "Yes. **Social posts → Calendar** puts posts and articles on one grid (**Show: All**, the default): an article sits on the day and hour it is due, in blue, or went out in the last 120 days, in green, and opens when you click it. It can't be dragged there — **Show: Articles** is the publishing month (the same as Articles → Calendar), where an admin drags an article to a day, and **Show: Posts** is the posts alone. An article at final approval with no date has no day to sit on, so the grid says how many there are instead.\n\nSeparately, with the video studio on, Production → **Calendar** lays out content projects by publish date plus scheduled blog publishes (the ✍ entries, which link straight into the post editor).",
        links: [{ label: "Social posts → Calendar →", href: "/social/calendar" }, { label: "Production → Calendar →", href: "/production/calendar" }],
        tags: ["calendar", "unified", "schedule", "articles", "blog", "posts", "one grid"],
      },
    ],
  },
  {
    id: "team-admin",
    label: "Team & admin",
    color: "var(--indigo)",
    soft: "var(--indigo-soft)",
    entries: [
      {
        q: "How do I find and change a setting?",
        a: "**Settings** opens on one list of every setting, in five groups — **Who can do what**, **What runs by itself**, **When things go out**, **Keys and connections** and **This workspace** — and each row says what it is set to now. Type any word into **Find a setting** to narrow the list.\n\nA small setting changes where it is: **Change** opens it under its row, with a sentence saying what the new value will do. **Save**, and the top of the list says what it is now, with **Undo** to put it back as it was. Turning on **Full autonomy** asks you to type AUTONOMOUS and shows what each step will do first. The larger settings — People, Posting slots, Connections, AI keys and the like — are pages: **Open** on their row.\n\n**Needs attention**, above the list, gathers what is wrong now, each with the button that fixes it. **Pause everything** stops everything the engine does by itself until you press **Resume everything**; nothing is deleted. Editors and viewers see the same list without the Change buttons. Every Settings page is listed at the foot, grouped as on the strip.",
        tags: ["settings", "find a setting", "change", "undo", "needs attention", "pause everything", "workspace name", "time zone", "video budget"],
        links: [{ label: "Settings →", href: "/setup" }],
      },
      {
        q: "How do I invite a teammate?",
        a: "Settings → **People** → enter email + role (Admin / Editor / Viewer) → **Send invitation**. They get an email link; on accept, they join your workspace.",
        tags: ["invite", "team"],
      },
      {
        q: "How do I reset a forgotten password if I can't sign in?",
        a: "**Signed out:** on the sign-in page, press **Forgot password?** at the right of the Password label (or **Reset your password** in the message after a wrong password). Enter your email and press **Send reset link**; the link works once, for an hour. It's sent from your workspace's mailbox, so if nothing arrives, ask one of its admins.\n\n**Signed in:** your avatar → **Your settings** → **Change password**.\n\n**For a teammate (admins):** Settings → **People** → their row → **Reset link** makes a one-hour, single-use link to give them directly — for when the reset email can't arrive.",
        tags: ["password", "forgot password", "reset password", "reset link", "sign in", "can't sign in", "change password"],
        links: [{ label: "Change password →", href: "/settings#password" }],
      },
      {
        q: "What can each role do?",
        a: "**Admin** = everything, including user management and workspace settings.\n**Editor** = create/edit scripts, run AI, manage channels, voice, audience, ideas, research.\n**Viewer** = read-only — sees scripts and research but can't generate or edit.",
        tags: ["roles", "permissions"],
      },
      {
        q: "Is there a cost?",
        a: "No. MeYouSocial Publisher has no billing, no credits, no payments. AI usage is unmetered for invited members. Admins can optionally set soft monthly limits per user (under Settings → Usage) to bound shared infrastructure cost.",
        tags: ["cost", "billing", "limits"],
      },
      {
        q: "How do soft limits work?",
        a: "Settings → Usage → set caps for scripts/month, thumbnails/month, agent runs/month, channels per workspace. Leave blank or 0 for unlimited. They're operational guards, never a paywall.",
        tags: ["limits", "caps"],
      },
      {
        q: "Can several companies share one install?",
        a: "Yes — each company lives in its own **workspace** with fully separate content, team, API keys, SMTP and branding. Signing up creates your company's workspace (rename it under Settings → Workspace); invite teammates from Admin. Someone invited to your workspace who signs up via the invite link joins **your** workspace directly. People who belong to several companies get a workspace switcher in the header. If you open something that belongs to another of your workspaces — an article, a social post, an idea, a script, a project, a render, a campaign, a Topic, a channel or a conversation with Elsie; a tab reloaded after switching somewhere else, a link from an email or a notification — a page says which workspace has it and offers **Switch to … and open it**, or **Stay in …**, instead of \"not found\". A plain \"not found\" means it is in no workspace you are an active member of, or it was deleted.",
        tags: ["multi-tenant", "companies", "workspaces", "teams"],
      },
      {
        q: "What should I do first in a new workspace?",
        a: "Open the **Inbox**. A workspace that started with a free trial or a meyousocial.com membership shows its admins a list there, **Set up Publisher**: say what the company does, connect a social account, pick posting times and write a first post. Connecting a website is optional. A membership's workspace also needs its own AI key, which Publisher uses from the first payment on. Steps tick themselves once they're done, and the list goes when nothing that matters is left. **Hide this list** puts it away for you; **How things are**, the Inbox's second tab, brings it back.",
        tags: ["first day", "getting started", "set up", "setup", "new member", "checklist", "start"],
      },
      {
        q: "What does Publisher do that we aren't using yet?",
        a: "The **Inbox** says so. Its last tab, **How things are**, has a list called **Not in use yet**: the helpers this workspace has everything for and nobody has switched on, such as alerts on your phone, a page every post leads to, or sorting all waiting ideas at once. Each line says what it would do here, counted from your own posts and ideas, what it costs, and where to switch it on. Beside the queue you see the first of them.\n\nThe list only points: pressing a button opens the page, and nothing changes until you decide there. A line goes by itself once the helper is in use, and something you switched off again on purpose doesn't come back, except alerts: those are your own, on each device. **Not for us** puts a line away for you alone; **Show them again** at the foot of the list brings it back. You only see what your role can switch on.",
        links: [{ label: "Not in use yet →", href: "/inbox?view=status#not-in-use" }],
        tags: ["not in use", "unused", "features", "switch on", "what can it do", "suggestions", "helpers", "hide", "not for us", "discover"],
      },
      {
        q: "How does a new workspace start — the free trial and membership?",
        a: "Two ways. **A free trial**, while the platform has trials open (they start off): anyone can sign up at Publisher's sign-up page (or, signed in, from Settings → **New workspace**) and gets a workspace of their own for a set number of days, running on MeYouSocial's AI with an allowance of AI writing and pictures — one trial per person, no card. A banner shows the days left and how much of the allowance is used; video renders as a placeholder until there's a membership. **A membership** at meyousocial.com makes a member workspace — or, with the same email, turns your trial into one, so nothing is lost. For now everyone signs up there: Publisher's own sign-up page sends visitors to the membership page. A membership that starts with a **free trial** gets its workspace at once, under the same AI allowance as Publisher's trial (and video as a placeholder); the first payment lifts it. **From the first payment on, a member's workspace runs on its own AI keys**, added under Settings → Keys: until it has one, nothing new is written and Elsie can't answer, while publishing and scheduled posts carry on. When a trial ends, its allowance runs out, or a membership ends, the workspace is **paused**: kept whole, nobody can open it, nothing publishes, no AI runs, and what you connected to it (AI apps, Producer Studio) is turned away with the reason — and it opens again as it was when a membership starts. The banner on a membership's trial names the day it is paused if no payment has arrived. When the platform operator has turned them on, the workspace's admins are also **emailed**: a few days before the trial ends, at 80% of the AI allowance and when it is paused, and someone who hasn't joined yet is reminded once. The operator sets that, the trial's terms and what each membership gives on Settings → Sign-ups.",
        tags: ["trial", "free trial", "membership", "sign up", "paused", "on hold", "new workspace"],
      },
      {
        q: "Is there a limit on web searches?",
        a: "Only for a workspace that came with a free trial or a membership and has no search key of its own. It makes a set number of searches a month on Publisher's own search keys: **Settings → Keys**, under **Live sources**, says how many are used. The number starts again on the 1st.\n\nPast it, research, ideas and source checks use the free search instead, so nothing stops, though the free search can be busy.\n\nAdd your own **Tavily**, **Serper** or **Exa** key on the same page and there is no limit: yours is used first.",
        links: [{ label: "Live sources →", href: "/admin/api-keys#reach" }],
        tags: ["search", "web search", "limit", "allowance", "tavily", "serper", "exa", "trial", "membership", "searches a month"],
      },
      {
        q: "Can Claude or another AI app work in Publisher?",
        a: "Yes — ChatGPT, Claude on the web or in its app, Claude Code, and other AI apps that take an MCP server address. An admin connects each one, once:\n\n1. In **Settings → API tokens**, copy the address under **Connect an AI app** and follow the steps there for your app. In ChatGPT that is **Add custom MCP server** on its plugins page; in Claude, **Connectors → Add → Add custom connector**.\n2. The app opens Publisher, which asks you. Check the site it names, pick the workspace, choose **Read only** (it looks things up) or **Read and write** (it also adds and drafts), and press **Allow**.\n\nAn app that can't sign in takes a token instead: on the same page, name it, choose what it may do, press **Make a token** and copy it — it is shown once.\n\n**What it can do:** read your Topics, ideas, articles, posts, scripts, saved research and results, and the brand's voice; with read and write, add ideas, have articles and their images made, fill an article's fields, apply an improvement, write social posts and start scripts.\n\n**What waits for you:** everything it makes. Ideas land on the board as Discovered, posts always wait on **Approvals** (marked *an AI app*), articles stop at review. It can't approve, publish, schedule or send, change a setting, or touch people. While **Full autonomy** is on it also can't start or change an article, or add a Topic or a keyword, because the engine would publish what came of it with nobody looking.\n\nIt works as the admin who connected it, in that one workspace: when they leave it, the app stops. **Sign out** (or **Revoke**, for a token) stops it at once, and an app nobody uses for 90 days signs itself out. The other admins get a notice when one is connected. What it added or changed is in the **Audit log**, under its name. AI work it asks Publisher for uses your workspace's AI keys and allowance.\n\n**Asked to allow an app you aren't connecting yourself?** Press **Don't allow**. An app can call itself anything; the site Publisher names is the part it can't make up.",
        links: [{ label: "API tokens →", href: "/admin/api-tokens" }, { label: "Approvals →", href: "/social/approvals" }, { label: "Audit log →", href: "/admin/audit-log" }],
        tags: ["claude", "ai app", "mcp", "connector", "connect", "claude code", "chatgpt", "agent", "assistant", "token", "api", "integration"],
      },
      {
        q: "Can Zapier, Make or our own system follow what Publisher does?",
        a: "Yes, both ways.\n\n**Publisher tells them.** In **Settings → Other tools**, an admin adds an https address and picks what it is told: an article went live, an article couldn't be published, a social post went out, a social post didn't go out on some account. In Zapier the address comes from **Webhooks by Zapier → Catch Hook**; in Make, from **Webhooks → Custom webhook**. **Add and send a test** checks it. If the other tool doesn't answer, Publisher tries again, six times over about two hours, and then tells the admins. Each address shows its latest notices, and up to 5 can be added. Every notice is signed: **Show the signing secret** gives the secret your own system checks it with.\n\n**They ask Publisher.** With a token from **Settings → API tokens**, a program can list articles, read one, or have Publisher write one from a title. A draft started this way waits at review like any other; no program can approve or publish. While full autonomy is on, or the workspace is paused, starting one is refused. Every address is listed at `/api/v1`.",
        links: [{ label: "Other tools →", href: "/admin/other-tools" }, { label: "API tokens →", href: "/admin/api-tokens" }],
        tags: ["zapier", "make", "webhook", "webhooks", "api", "integration", "notice", "other tools", "signed", "signature", "secret", "automation", "crm", "follow"],
      },
      {
        q: "How do I get an AI key, and how do I know it works?",
        a: "An AI key is a long password an AI company gives you so that Publisher can write on your account there; that company bills you for what you use. A workspace that came with a meyousocial.com membership and has no key yet shows **Add your own AI key** at the top of Settings → **Keys**: three ways to get one (Google, Anthropic or OpenRouter), step by step, and one box that takes any of them. Google's also makes pictures and video. When you save a key for Google, Anthropic, OpenRouter or OpenAI, Publisher **tries it** and tells you what came back: that it works and which model writes here now, that the account has no credit yet, or that the company doesn't know the key, in which case it isn't saved. A key that can't write yet isn't saved either while something else writes here, so nothing stops. If the company that writes here turns its key away and nobody picked its model, the key that works takes over, and Publisher says so. **Check it**, beside a saved key, tries it again, for example after you added credit. A try asks for one word, so it costs next to nothing. A Claude Pro plan doesn't pay for an Anthropic key: that account needs its own credit.",
        links: [{ label: "Settings → Keys →", href: "/admin/api-keys" }],
        tags: ["ai key", "api key", "get a key", "add a key", "test a key", "check a key", "no credit", "billing", "google", "anthropic", "openrouter", "membership"],
      },
      {
        q: "Whose API keys does my workspace use?",
        a: "Your own, when you've pasted them: everything under Settings → **Keys** (LLMs, search, ElevenLabs, image/video/TTS switches) is saved **per workspace**. If your workspace hasn't set a key, it uses one another of your workspaces shares with it, then the platform's shared key — the card shows which one is in effect. OpenRouter works the same way: your own key first, then the platform's shared OpenRouter key. **A paid membership is different: its workspace uses only its own AI and voice keys, or ones shared with it.** One Anthropic, Google or OpenRouter key is enough for writing; pictures need an OpenAI or Google key, video needs a Google key, and the AI company bills you for what you use. A band at the top of every page says so while the writing key is missing. The one deliberate exception is the **YouTube Data API key**: it only reads public data, so a single platform-provided key serves every workspace and its card says so (there's nothing for you to set up). Same for **SMTP**: your notification and invitation emails go out through the server you configure under Settings → Email, visible only to your workspace.",
        links: [{ label: "Settings → Keys →", href: "/admin/api-keys" }, { label: "Settings → Email →", href: "/admin/email" }],
        tags: ["api keys", "smtp", "per-workspace", "tenant", "own key", "membership", "add a key"],
      },
      {
        q: "Can different jobs use different AI models?",
        a: "Yes — an admin turns it on under Settings → **Workspace**, in *A model for each kind of job*. Off, every job uses the workspace's default model. On, each kind of job runs on one of three tiers. **Light** is for short things you can fix in seconds: SEO fields, keywords, image prompts, the draft buttons on fields, tailoring a post per network. **Best** is for article drafts, the automatic review and scripts. **Standard** — your default model — does everything else. Light and Best are each automatic (the fast and the top model from the same provider as your default) or a model you pick; the card lists every job under its tier and names the model before you save, because Best can cost more than your default. A model chosen on one article, script or channel is never replaced. The tier comes from the kind of job, not from a model guessing how hard a request is. While this is on, Settings → **Usage** shows each job's tier.",
        links: [{ label: "Settings → Workspace →", href: "/admin/settings#tiers" }, { label: "Usage →", href: "/admin/usage" }],
        tags: ["model", "models", "tier", "tiers", "light", "standard", "best", "cheaper", "cost", "haiku", "sonnet", "opus", "flash"],
      },
      {
        q: "Can Elsie run on a cheaper model?",
        a: "Yes. On the same card, *Elsie's own replies use* can be Light, Standard (the usual) or Best; it applies while matching is on. On Light she reads and answers on the lighter model, and anything she would **change** is asked again of your Standard model first — and still waits for your Yes on its card. Her list of suggestions never uses a model at all.",
        links: [{ label: "Settings → Workspace →", href: "/admin/settings#tiers" }],
        tags: ["elsie", "assistant", "model", "cheaper", "light", "tier"],
      },
      {
        q: "Can I use DeepSeek?",
        a: "Only as the Light model, and only when an admin allows it for the workspace. On the same card tick *Allow DeepSeek for this workspace*, save a DeepSeek key under Settings → **Keys**, then pick DeepSeek Flash as the Light model. Saving makes one short test call on your key and refuses the pick if DeepSeek doesn't answer. DeepSeek's privacy policy says it processes and stores what it is sent in China and may use it to improve its models, which is why nothing is sent to it until you choose it. What it receives is what Light jobs work on: your brand context, the text of the articles and posts involved, and your conversations with Elsie if she is set to Light. Unticking the box stops every call to it. It has no price until the platform operator enters one on Usage.",
        links: [{ label: "Settings → Workspace →", href: "/admin/settings#tiers" }, { label: "Settings → Keys →", href: "/admin/api-keys" }],
        tags: ["deepseek", "flash", "model", "light", "china", "cheaper"],
      },
      {
        q: "Can I use OpenRouter — GPT, Llama, Mistral and other models?",
        a: "Yes. OpenRouter is one key for hundreds of models from many companies. Once an OpenRouter key resolves for your workspace — your own, saved under Settings → **Keys** (it is checked with OpenRouter when you save it, and the page says how much credit is left on it), one another of your workspaces shares, or the platform's shared key — every model picker gains an **OpenRouter** group: Settings → Workspace's default model, the Light and Best tiers, and the model on a channel, article or script. The newest Claude Sonnet comes first, and each model shows OpenRouter's price per million tokens. Only models that can give structured answers are offered, because outlines, reviews and idea scoring need them. Your own key comes first; without one, the platform's shared key is used and its calls count against your monthly AI budget. Pictures, video and voice stay on their own providers. Settings → **Usage** shows what OpenRouter reported each call cost. If OpenRouter refuses your key, runs out of credit or rate-limits you, the Inbox says so in OpenRouter's own words.",
        links: [{ label: "Settings → Keys →", href: "/admin/api-keys#key-openrouter" }, { label: "Settings → Workspace →", href: "/admin/settings" }],
        tags: ["openrouter", "gpt", "llama", "mistral", "model", "models", "provider", "credit"],
      },
      {
        q: "What happens when our AI provider refuses — can another model take over?",
        a: "Yes, if an admin names a **second writer** under Settings → **Workspace**, in the card *A second writer* (or from the Settings list). When the model a job asked for is **refused** — out of credits, over its limit, a key it rejects, or a model it no longer offers — the same request goes to the second writer, and its answer is used. Without one, the job gets placeholder text and nothing is written, as before.\n\n· **It uses only this workspace's own keys** — a key saved under Settings → Keys, or one another of your workspaces shares. Never the platform's keys. The picker offers only models with a key of your own, and picking one makes one short test call; a model that doesn't answer isn't saved.\n· It can be Claude, Gemini or any OpenRouter model. Never DeepSeek (Light jobs only), never the placeholder writer, never the model that was refused. From the same company it takes over only when that one model is no longer offered — out of credits or a rejected key affects all of that company's models alike.\n· **The Inbox still says the first one refused, and why**, and adds that the second writer is writing in its place. The card on Settings → Workspace says when it last did. Each call it makes is counted under its own name on Settings → Usage.\n· Only refusals hand over. A one-off error or a slow answer does not.\n· A reply that has already started streaming is not handed over halfway.",
        links: [{ label: "Settings → Workspace →", href: "/admin/settings#second-writer" }, { label: "Settings → Keys →", href: "/admin/api-keys" }],
        tags: ["second writer", "fallback", "backup", "refused", "credits", "out of credits", "rate limit", "placeholder", "model", "provider", "openrouter", "gemini", "claude"],
      },
      {
        q: "How do I schedule social posts (like Buffer/Hootsuite)?",
        a: "Open **Social** in the sidebar. Pick which connected accounts to post to, write once (a live counter warns when you exceed the tightest network's limit), optionally attach images, then **Post now**, **Schedule** for a date/time, or **Add to queue** to take the next free slot on your posting schedule. Scheduled posts publish automatically within about a minute of their time. The queue below the composer shows what's scheduled (grouped by day), your drafts, and history — each post shows per-network status, so if one network fails you can **Retry** just that leg, or **Duplicate** to repost. The rest of the Buffer-style toolkit lives on the same page: **campaigns** (a named series with its own UTM tag), **evergreen recycling**, **slot categories**, an optional **approval workflow**, and **CSV import** — each has its own question in this Help centre. Connect accounts first under Settings → Connections.",
        links: [{ label: "Open Social posts →", href: "/distribute" }, { label: "Settings → Connections →", href: "/admin/connections" }],
        tags: ["social", "schedule", "buffer", "hootsuite", "posting", "queue", "calendar"],
      },
      {
        q: "How do we send email and post to social?",
        a: "Settings → **Connections**. Social profiles connect through **Zernio** — LinkedIn, X/Twitter, Facebook, Instagram, Threads, Bluesky, TikTok, YouTube, Pinterest, Reddit, Google Business, Telegram, Snapchat, WhatsApp and Discord — via a guided OAuth pop-up, so no passwords are stored in the app. Your mailbox connects separately through **Unipile** (Gmail, Outlook, or any IMAP), because email is a different channel: notifications send from a connected mailbox over HTTPS, which is the reliable path here since the server blocks direct SMTP. The platform operator can choose one connected mailbox to send the notification emails of every workspace, or only of the workspaces they tick (Settings → **Email**) — notices, the digest, scheduled reports, invitations, and sign-up and password-reset mail — so a workspace without a mailbox of its own still gets them; Settings → Email says which mailbox sends yours. Blog social variants gain a **Post now** button in the article's Going out group that publishes to the matching connected profile. Each one is posted once: while it is being sent, or when no answer came back and it may have posted, Post now is gone and **Open the post** shows what became of it; one a network refused offers **Try again**, and retrying it under Sent shows on the article too. Each company connects its own accounts; nothing is shared, and a default account per platform is used when you have more than one.",
        links: [{ label: "Settings → Connections →", href: "/admin/connections" }],
        tags: ["email", "smtp", "social", "posting", "zernio", "unipile", "connections", "linkedin", "facebook", "twitter"],
      },
      {
        q: "Which version of Zernio does Publisher use?",
        a: "Version 1, until the platform operator changes it. Zernio now adds new features only to version 2 of its service, so Settings → **Connections** has a card for the operator, **Zernio version 2**, with four switches: Reading, Engage and connecting, Notices from Zernio, and Sending posts.\n\n· Each can be turned on for one workspace first, or for all, and turned back at any time.\n· **Compare both versions** reads the workspace's accounts, posts, results and follower counts from both and says what differs. It changes nothing. Where a network doesn't give a figure, such as clicks on Instagram or saves on Facebook, version 1 says 0 and version 2 leaves it blank, so Publisher shows a dash; the comparison says so and doesn't count it as a difference.\n· Notices need a webhook of their own in Zernio. **Set it up in Zernio** makes it and has Zernio send a test; the switch can't be turned on before one has arrived.\n· A post whose send got no answer is always finished on the version it was sent on, so a switch never sends anything twice.\n\nNothing changes on the other pages: posts, Engage and results look and work the same.",
        links: [{ label: "Settings → Connections →", href: "/admin/connections#zernio-v2" }],
        tags: ["zernio", "version 2", "v2", "api", "webhook", "switch", "operator", "connections"],
      },
      {
        q: "Can Publisher's notices go to Slack or Telegram?",
        a: "Yes — **Settings → Slack & Telegram** (admins). Each workspace connects its own:\n\n· **Slack** — paste the address of a channel. In Slack it comes from an incoming webhook: at api.slack.com/apps make an app for your Slack workspace (From scratch), turn on **Incoming Webhooks**, press **Add New Webhook**, pick the channel and copy the address. Saving sends a test message; an address Slack refuses isn't kept, and once saved it is never shown again.\n· **Telegram** — press **Connect a chat**, then **Add the bot to a group** (or **Open a chat** with it, for yourself) and press **Start** in Telegram. The link works once, for 30 minutes. The bot says “Connected” in the chat. Publisher has one bot for every workspace, set up once by the platform operator.\n\nFor each, tick what goes there: **what needs someone** (approvals waiting, a client's answer, an account that stopped working), **what was published**, **sends that failed**, and **the weekly summary** — Monday from 09:00 in the posting time zone, with the week's numbers. They are the same notices as the bell, said once per event; a person's own notices (a mention, a security change) never go to a chat. **Send a test** checks it any time, and the page says when the last message went through, or why it didn't. Every admin is told when notices start going to a new channel or chat.",
        links: [{ label: "Slack & Telegram →", href: "/admin/notices" }],
        tags: ["slack", "telegram", "notifications", "notices", "chat", "channel", "webhook", "bot", "weekly summary"],
      },
      {
        q: "Can Publisher alert me on my phone or computer?",
        a: "Yes, on each device you choose. Open **Notifications** on that device, go to **Alerts on your phone or computer** and press **Turn on for this device**. Your browser asks for permission; allow it. Then press **Send a test**. An alert shows up with Publisher closed too, and pressing it opens what it is about.\n\n· **On an iPhone or iPad**, add Publisher to the Home Screen first: in Safari press **Share**, then **Add to Home Screen**. Open it from there, sign in, and turn alerts on. It needs iOS 16.4 or later.\n· **What alerts you**: something that needs approval, a publish that failed, a review or thread given to you, someone mentioning you, a direct message on a social account, a new review, and an account that stopped working. A comment on one of your posts gives a notice but no alert, unless you tick it. Tick others, or untick these, in the **Alert** column under Delivery. It is set for each workspace.\n· **What it shows**: the notice's title, the workspace and a line of text, on a locked screen as well if your device allows it.\n· **Turning it off**: press **Turn off here**, or **Remove** beside a device you no longer use. Signing out of a browser ends its alerts, and so does someone else signing in there.\n· A device marked **stopped** no longer accepts them, for example after its browser's data was cleared. Turn it on again there.\n\nNobody can turn alerts on for you, and they are off until you do.",
        links: [{ label: "Notifications →", href: "/notifications#alerts" }],
        tags: ["alert", "alerts", "push", "phone", "mobile", "iphone", "android", "desktop", "notification", "notifications", "device", "lock screen"],
      },
      {
        q: "Why did a notice close by itself?",
        a: "Because what it asked for is settled. Every few minutes, and each time you open **Notifications**, Publisher looks at your unread notices:\n\n· **Needs approval** closes once the post or article was approved, sent back or deleted, by anyone.\n· **A failed send or publish** closes once the post went out or the article was published.\n· **No source for a claim**, **a picture that kept failing review** and **an article that couldn't be written** close once that is sorted out.\n· **A broken account** closes once it works again.\n· **A new message** closes once someone answers it in Engage, marks the thread as read or sets it aside.\n· **The same notice said again** leaves one unread, the newest.\n\nNothing is deleted: the notice stays in the list with **Settled** and the reason. If the same thing is asked for again, it opens again or a new one comes. Comments, mentions, decisions and security changes never close by themselves while what they are about exists, because only you can say you have read them.\n\nBeside the workspace menu, a red **elsewhere** counts what needs you in your other workspaces. When nothing does, a grey **unread elsewhere** says there are notices to read.",
        links: [{ label: "Notifications →", href: "/notifications" }],
        tags: ["notifications", "notice", "bell", "unread", "read", "settled", "closed", "disappeared", "count", "badge"],
      },
      {
        q: "What happens when I open a notice email?",
        a: "It opens the notice through the bell: that notice is marked read, Publisher switches to the workspace it is about, and you land on the page it points to. If you are signed out, you sign in first and then land there. Which notices email you is yours to choose on **Notifications**; a notice you turned off in the bell still emails you if email is on, and that email goes straight to the page.",
        links: [{ label: "Notifications →", href: "/notifications" }],
        tags: ["email", "notifications", "bell", "read", "unread", "link"],
      },
      {
        q: "Where do we set our company's brand and personas — and where did Topics go?",
        a: "**Brand** in the sidebar — one page, one Save: brand colours and fonts, the logo and footer, the post-image style and frame, what the company does (it grounds every AI draft), what makes you different, your products and services, and the documents the writing draws on. Below them, **Kept elsewhere, used here** counts personas, keywords, Topics, connected social accounts and the app's own accent and logo, each with a link to its own page. All of it is per workspace, so each company on this install keeps its own, and each field has one editor. Tone of voice (the 7 Motifs), image sizes, tone guardrails and asset policy stay under Brand → Tone & motifs.\n\n**Topics** moved to **Ideas → Topics** on 2026-09-21: they are what the loop is about, not part of the identity — Research is matched to them, the board is in Topic lanes, and Measure reports what each earned. Brand keeps a pointer.",
        links: [{ label: "Open Brand →", href: "/brand" }],
        tags: ["brand", "identity", "personas", "topics", "company", "colors", "keywords"],
      },
      {
        q: "Where can I use Topics?",
        a: "A topic you add under **Ideas → Topics** is on every content surface: **article, video and social ideas**, **blog posts**, **videos**, **production projects** and **social posts**. Three things make them more than labels:\n\n· **They steer ideation** — discovery runs per Topic, emptiest first, and every idea it generates belongs to its Topic; the board is one lane per Topic. Research groups outliers under the Topic they match. In the social composer, the chosen topic's related phrases appear as click-to-insert chips.\n\n· **They follow the work** — promoting an idea to a draft carries the topic onto the post, a social idea onto its post, and packaging an article into a video carries it again, so you set it once at the start.\n\n· **They report back** — Measure → By Topic shows what each Topic earned per format, measured or a dash.\n\nDeleting a topic is safe: it clears the tag from anything using it and never deletes your content. Tasks don't have their own topic — they inherit their project's.",
        links: [{ label: "Manage topics →", href: "/ideas/topics" }],
        tags: ["topics", "themes", "ideation", "tagging", "content"],
      },
      {
        q: "Can articles and posts be written in another language?",
        a: "Yes. An admin picks it under Settings → **Workspace**, *Language for articles and posts*, and presses Save. From then on new ideas, articles, search titles, posts and captions are written in it.\n\n· **A text that exists keeps its own language** — an FAQ added to an English article is in English. To have one in another language, use **Another language** on its page.\n· **Ideas already on the board keep their titles.** Change a title before you draft it.\n· **Video scripts, voices and thumbnails** follow the channel's language, on the channel's page.\n· **Publisher itself stays in English**, and so do Elsie, the reviews and your settings.\n· The reading-ease score is for English only, so an article in another language isn't scored on it.\n· A headline in Arabic, Hindi, Chinese, Japanese, Korean or Thai isn't drawn on a branded picture; the strip along the bottom is.\n\nRead the first few before you publish: a person who knows the language should check them.",
        links: [{ label: "Settings → Workspace →", href: "/admin/settings" }],
        tags: ["language", "spanish", "french", "german", "portuguese", "translate", "translation", "multilingual", "other languages"],
      },
      {
        q: "Can we use our own logo and colors?",
        a: "Settings → **Workspace** → *Branding*: pick an accent color (presets or any hex) and upload a logo. The whole app chrome — buttons, active states, sidebar mark and menu — re-tints for members of your workspace only; other companies keep their own look. Note this styles the **app**; the brand used in generated content lives separately on Brand (colours, logo, frame) and under Brand → Tone & motifs (tone).",
        links: [{ label: "Settings → Workspace →", href: "/admin/settings" }],
        tags: ["branding", "logo", "colors", "accent", "personalization"],
      },
      {
        q: "Can two of our workspaces post to the same social account?",
        a: "Yes. It is made for products or subsidiaries of one company: the account stays connected in one workspace, and others may post to it.\n\n**To share**, an admin of both workspaces opens Settings → **Connections** in the one that connected the account, ticks the accounts under *Share accounts with another workspace*, picks the workspace and presses **Share accounts**. Nobody signs in again.\n\n**In the other workspace** the account shows in Compose with \"from\" and the name of the workspace that shares it. Its posts follow that workspace's own approval rules, queue and pause. Publisher picks a shared account for posts it writes itself only if an admin ticks that.\n\n**What stays with the owner**: comments, messages and reviews are answered in the workspace that connected the account, and only that workspace can reconnect or remove it.\n\n**To end it**, an admin on either side presses **Stop sharing** or **Stop using it** on the same page. Scheduled posts that were due to go to the account are then not sent there, and each says why.\n\n**Not both at once**: the **Calendar** shows the other workspace's scheduled posts to the account in violet, with its name. What the post says is shown only to people who are in that workspace too. **Add to queue**, and Publisher's own posts, keep an hour away from them, unless the next free slot that does is more than a week later. If you pick a time yourself that is closer, Compose and the Calendar say so; the time you picked stays.",
        links: [{ label: "Settings → Connections →", href: "/admin/connections" }],
        tags: ["share", "account", "accounts", "another workspace", "calendar", "same time", "subsidiary", "subsidiaries", "product", "products", "company", "connected", "linkedin", "facebook", "instagram"],
      },
      {
        q: "Can our workspaces share the same settings?",
        a: "Yes. It is made for products or subsidiaries of one company: set something once, and the other workspaces use it.\n\n**To share**, an admin of both workspaces opens Settings → **Workspace** in the one that decides, ticks what to share under *Settings shared between workspaces*, picks the other workspace and presses **Share settings**. Each choice says what it is set to now.\n\n**What can be shared**:\n- *Approval and the AI label*: whether social posts wait for an admin, and which carry the networks' Made with AI label\n- *Writing rules*: the Tone guardrails, and whether posts and articles are checked against them\n- *When articles go out*: the publish day and the publishing hours\n- *Link tagging and post categories*\n- *How post pictures look*: the picture style, the frame and its network icons\n\n**While it is shared**, a change reaches the other workspace at once. There the setting says which workspace it is set in, and it can't be changed there. A workspace that uses another's can't pass it on.\n\n**To end it**, an admin on either side presses **Stop sharing** or **Use our own again** in the same place. The other workspace's own settings were kept, and count again at once.\n\n**Each workspace keeps its own** time zone, posting slots, number of articles and posts a week, colours, logo, Topics, and what Publisher does by itself.",
        links: [{ label: "Settings → Workspace →", href: "/admin/settings" }],
        tags: ["share", "settings", "another workspace", "subsidiary", "subsidiaries", "product", "products", "company", "same", "approval", "rules", "publish day", "utm", "categories", "picture style"],
      },
      {
        q: "Can one workspace look like another of ours, or use its keys?",
        a: "Yes, if you are an admin of both. **Branding**: in the workspace that should change, Settings → **Workspace** → *Copy from another of your workspaces* replaces its accent color and logo with the other's, as a one-time copy (the logo becomes its own file, and later changes don't follow). **Keys**: in the workspace that holds them, Settings → **Keys** → *Share with* lets the other use its AI, search and voice keys without copying them; the provider bills the workspace that shares. **Social accounts**: in the workspace that connected them, Settings → **Connections** → *Share accounts with another workspace*. **Settings**: Settings → **Workspace** → *Settings shared between workspaces*. **Never shared**: the website connection, YouTube, the mailbox, file storage and analytics stay with each workspace.",
        links: [{ label: "Settings → Workspace →", href: "/admin/settings" }, { label: "Settings → Keys →", href: "/admin/api-keys" }, { label: "Settings → Connections →", href: "/admin/connections" }],
        tags: ["branding", "copy", "share", "keys", "demo", "workspace", "logo", "accent", "another workspace"],
      },
    ],
  },
  {
    id: "social",
    label: "Social & scheduling",
    color: "var(--azure)",
    soft: "var(--blue-soft)",
    entries: [
      {
        q: "Coming from Socialmonials — where is everything?",
        a: "Social posts has it all, on one row of tabs:\n\n· **Overview** — what is coming up and what needs you: five figures that each open their list, the problems with a fix each, the next five sends, the accounts and what went out lately.\n· **Compose** — Socialmonials' Publish screen, laid out message first. Pick the profiles (Select all / Clear all) and write: the message box is the first thing under them. Beside it, **As it will post** shows one card for each ticked network — the text that network will get, the characters left, and what it still needs (an image, a video); **Customize** on a card writes that network its own version. Under the message, one row of options — campaign, category, **watermark**, Topic, repost (Evergreen) — then **first comment** and **move links to the first comment**. One button sends, and it says what it will do: **Add to queue** when a slot is free, with the slot's time under it. The arrow beside it holds the other ways: **Post now · Schedule · Schedule at the best time** (once your best times are measured) **· Save as draft**.\n· **Queue · Sent · Drafts** — the lists: search, a chip for each kind with its count, Filters (Category / Social profile / Source) and the order on one line; Queue and Sent in weeks; one **⋯** menu on each row; the bulk bar once you tick a post; and on Drafts, why a draft can't go out.\n· **Approvals** — posts held for an admin's yes, when this workspace reviews posts.\n· **Calendar** — posts and articles on one grid, by month or week, or as an agenda; press a post to open it beside the grid with Move to, Edit and Post now, or drag it to move it.\n· **Engage** — Social CRM: comments, messages and reviews.\n· **Media** — the image and video library: a grid, the picture you press opens beside it with its name, description, Save, Use in a new post and Delete.\n· **More ▾** — the pages used less often. **Captions** is Caption Studio: the caption prompts (special days, weekly campaign, from image descriptions, event countdown) run for you. **Evergreen** is the posts set to repeat. **RSS** is feeds that bring in ideas or drafts. **Team sharing** is one link for the people you work with, so they can like and repost from their own accounts. While you are on one of them, More takes its name — **Evergreen ▾**, say.\n\nThe client switcher is the workspace switcher top left; Schedule (posting slots), Import (CSV) and Campaigns are under Settings → Schedule.",
        links: [{ label: "Open Social posts →", href: "/distribute" }],
        tags: ["socialmonials", "migration", "where is", "publish", "queue", "sent", "drafts"],
      },
      {
        q: "What does “Optimal” schedule at?",
        a: "The time your own posts have measured best at — never a guess. Publisher looks at the engagement rate of posts it has pulled numbers back for, finds a weekday-and-hour that beats your average by at least 25% with enough posts to judge, and schedules into the earliest free posting slot in that hour (or that hour's next occurrence this week).\n\nUntil there's enough data the option says *not measured yet* and why — how many measured posts it has and how many it needs.",
        links: [{ label: "Best time to post →", href: "/setup/schedule" }],
        tags: ["optimal", "best time", "schedule", "engagement"],
      },
      {
        q: "Can a long post go out as a thread, and where do I set a video's title or a Pinterest board?",
        a: "On each network's own card in **Compose** and the post editor.\n\n· **Send as a thread** — on X, Threads and Bluesky. A post too long for one goes out as several, cut at the ends of paragraphs and sentences, never inside a link, and numbered unless you turn that off. Pick **a new post at each paragraph** to decide the cuts yourself. The card and **Preview** show every post of it before you send; pictures go on the first. At most 25 posts.\n· **YouTube** — the video's title. Left blank, YouTube takes the first line of the text.\n· **Pinterest** — the board, the pin's title and where the pin leads. With no address given, it leads to the first link in the text. An admin can tick **Use this board for every pin that doesn't name one**, which the engine's posts follow too.\n· **Facebook** — a title for a Reel, once **Publish as** says Reel.\n· **Instagram** — **Trial reel**, for a post with one video.\n\nIf a network refuses a thread partway, the posts before it stay up, so Publisher asks you to check the network before a retry sends them all again.\n\nReddit isn't here: Reddit has shut out the service Publisher posts through since October 2026.",
        links: [{ label: "Compose →", href: "/social/compose" }],
        tags: ["thread", "x", "twitter", "threads", "bluesky", "long post", "too long", "youtube title", "pinterest board", "pin", "reel title", "reddit"],
      },
      {
        q: "Can I post a poll, a PDF carousel, or tag people?",
        a: "Yes, on the network's own card in **Compose** and the post editor.\n\n· **LinkedIn: Add a PDF** — shown there as pages people swipe through, with the title you give it. One PDF of up to 60 MB, not locked with a password. It goes in place of the post's pictures.\n· **LinkedIn and X: Add a poll** — two to four choices, open for 1, 3 or 7 days (14 on LinkedIn too). On LinkedIn the question is its own box, or the first line of the text when that is blank; on X the text is the question. A poll goes out with no picture, and can't be changed once it's out.\n· **Instagram: Collaborators and People to tag** — usernames, with a comma between two. Up to 3 collaborators, who each get an invite; the post shows on their profile once they accept. Instagram leaves out an account that can't be invited without saying so. A Story takes tags but no collaborators.\n\nOnly that network's version changes: the others keep the post's pictures. Choices take 30 characters on LinkedIn and 25 on X. **Preview**, the post's page and a client's approval page all show the poll, the PDF and the people.",
        links: [{ label: "Compose →", href: "/social/compose" }],
        tags: ["poll", "pdf", "carousel", "document", "swipe", "linkedin", "x", "twitter", "instagram", "collaborator", "collab", "tag people", "mention"],
      },
      {
        q: "Can a script's promotion posts go straight to Compose?",
        a: "Yes. On a script's **Publish & promote** page, the X thread, the LinkedIn post and the Instagram caption each have **Open in Compose** once they're written: Compose opens with the text in it and that network's profiles ticked, the X thread already set to go out as a thread. Nothing is sent until you send it. The **Blog adaptation** has **Make it an article**, which puts it in Articles as a draft, once; pressed again it opens that article.",
        links: [{ label: "Compose →", href: "/social/compose" }],
        tags: ["script", "promo", "promote", "thread", "linkedin", "instagram", "blog", "article"],
      },
      {
        q: "Which networks take a first comment?",
        a: "Facebook, Instagram, LinkedIn and YouTube — the ones Zernio supports — and never on a Story. X and TikTok have no first comment, so a post there keeps its link in the caption even when *Move links to the first comment* is on. Links moved into the comment keep their UTM tags.\n\nLinkedIn and Instagram both hold back posts with a link in the caption, which is why moving it helps.",
        links: [{ label: "Compose →", href: "/social/compose" }],
        tags: ["first comment", "link", "linkedin", "instagram", "facebook"],
      },
      {
        q: "Can our team share Engage — who answers what?",
        a: "Yes. In **Social posts → Engage**:\n\n· **Assign a thread** — open a message thread or a post's comments and pick someone under **Assigned to** (any editor or admin here). They get a notification, the list shows who has it, and **Assigned to me** filters to yours.\n· **Saved replies** — the reply box has **Insert a saved reply**: your snippets from Compose, with any category named like \"Replies\" listed first. It goes in where the cursor is.\n· **The 24-hour window** — Facebook and Instagram only take a DM reply within 24 hours of the person's last message, so an open thread counts down the time left (amber under three hours, then \"closed\").\n· **You are told** — a new direct message gives a notice to whoever has the thread, or to every editor and admin when nobody does. If a Facebook or Instagram message is still waiting about three hours before its time is over (or at 17:00, when that would be at night), one last call follows, unless you already answered in the network's own app. A new review and a comment on one of your posts give a notice the same way; comments under one post share a notice that says how many are waiting. They have no time limit, so no last call. Reviews on Google and Facebook are looked for once an hour, so a notice can take that long. **Notifications** says what reaches you in the app, by email and as an alert.\n· **Set aside one comment** — inside a post's comments, set aside a single comment (spam, or nothing to say). It stays on the post; it just stops counting as work.\n· **Approval for editors' public replies** — while this workspace reviews posts before they go out, an editor's comment on a post is **submitted for approval** instead of posted. Admins see it waiting at the top of Engage and on the post, can edit it, then **Approve & send** or **Decline** (with a reason the editor is told). Direct messages stay the editor's to send.\n\nNone of this reaches the network until someone presses Send or an admin approves.",
        links: [{ label: "Engage →", href: "/social/engage" }],
        tags: ["engage", "inbox", "assign", "team", "saved replies", "approval", "24-hour", "dm", "comment", "review", "message", "notice", "reminder", "alert"],
      },
      {
        q: "How does TikTok posting work?",
        a: "When a TikTok account is selected, its card appears: **who can view the video** (TikTok requires you to choose — there is no default), whether others may comment, duet or stitch, the **AI-generated** and **commercial content** disclosures, and **Hold as draft in TikTok** to finish it in the TikTok app. TikTok's music and branded-content declarations are shown before you send, as TikTok requires.",
        links: [{ label: "Compose →", href: "/social/compose" }],
        tags: ["tiktok", "privacy", "duet", "stitch", "disclosure"],
      },
      {
        q: "Can I see what the engine would post before I switch anything on?",
        a: "Yes. An admin opens Settings → **Automation** and presses **Change these, and see an example**. The page holds the three choices about the engine's own posts: **how often they are about you**, **where they lead** and **longer posts**.\n\n1. Press **Fill in suggestions** to have Publisher fill in what you haven't chosen yet, or choose yourself. Nothing is saved by that.\n2. Press **Write an example**. Your AI writes one post with what is chosen on the page, and you see it the way each network would show it, with the first comment and the longer text.\n3. Change something and press **Write another**, or press **Save**.\n\nThe example goes through the same checks as a real post. If the engine would refuse it, or keep it on Approvals because it breaks one of your rules, the page says so. It is never sent and never kept, and the idea it was written from stays where it is.\n\nIt is written from the idea the engine would take next. You can pick another from the list. With no approved idea, it uses one that waits for your yes, or else the idea behind a post you already have.\n\nEach example uses a little AI credit, about one to four calls. A picture isn't made for it.",
        links: [{ label: "Automatic posts →", href: "/setup/automation/posts" }],
        tags: ["example", "preview", "try", "before", "automatic posts", "engine", "switch on", "sample", "suggestions", "about us", "longer", "link"],
      },
      {
        q: "Can I keep the engine's posts from always being about us?",
        a: "Yes. Under Settings → **Automation** → **Change these, and see an example**, in **How often posts are about you**, an admin picks **About every other post** or **About one post in three**. Until then nobody counts.\n\n**What changes.** Before the engine writes a post it looks at your latest ones. When one of them was about you, the next is for the reader: a step to take, a question to ask, a mistake to avoid, without your company or a product in it. An idea that isn't about you then goes ahead of one that is, and the order on the Ideas board shows that. New social ideas keep to the same share.\n\n**What counts as about you.** The words of the post name your company, a product listed on Brand, or your website. Hashtags and links don't count. The card also shows names that keep coming back in your posts; tick the ones that are yours, and type any other product under them.\n\n**What it never does.** It doesn't change or hold back a post you write, though yours are counted too, because your readers see them all. When every idea waiting is about you, the first one is written anyway, so the week isn't empty. Posts already written stay as they are.\n\nThe card says how many posts of the last 30 days named you. Once eight posts of each kind have been measured, it also compares how much people did with them.",
        links: [{ label: "Automatic posts →", href: "/setup/automation/posts#about-you" }],
        tags: ["promotional", "salesy", "selling", "too much about us", "product", "balance", "mix", "share", "readers", "value", "engine", "advertising"],
      },
      {
        q: "Can the engine write longer posts for LinkedIn?",
        a: "Yes, once an admin ticks the network, under Settings → **Automation** → **Change these, and see an example**, in **Longer posts**. Until then the engine writes one short text, up to 240 characters so that it fits X, and sends it to every network.\n\nYou can tick **LinkedIn**, **Facebook** and **Instagram**. A network you tick gets a text of its own, usually 600 to 1,100 characters: the same point as the short post, carried further. X, Threads and the rest keep the short one.\n\n**What it is written from**: the same facts as the short post, and for a post that shares an article, the article itself. It goes through the same checks: no made-up figures, the right day, no repeat of an earlier post, and your own rules. If it doesn't pass, that network gets the short text, and the post still goes out on time.\n\n**Where you see it**: in the post's preview and on Approvals, where that network's tab says **own text**, and in the editor under **Text just for LinkedIn**, where you can change it.\n\nPosts already written stay as they are, and so do posts you write yourself. A post that shares an item from an RSS feed stays short, because Publisher knows only the item's title. Each longer text takes one or two more AI calls.",
        links: [{ label: "Automatic posts →", href: "/setup/automation/posts#longer-posts" }],
        tags: ["longer", "long post", "linkedin", "facebook", "instagram", "length", "characters", "engine", "short", "caption"],
      },
      {
        q: "Can the engine's posts link to our website?",
        a: "Yes, once an admin turns it on, under Settings → **Automation** → **Change these, and see an example**, in **Where posts lead**. Until then a post the engine writes from a Topic has no link.\n\n1. Press **Fill in suggestions**. Publisher reads your site's list of pages and fills the empty boxes with a page that seems to fit each Topic; it also suggests the other two choices on the page, where you have made none. Check each one; you can also pick or type an address.\n2. Fill in **Every other post**: the page for a Topic without its own. Your home page is a fair choice.\n3. Tick **Put a link to our website on the posts the engine writes** and press **Save**. Each new page is opened first, and one that isn't there is refused.\n\n**Where the link goes**: LinkedIn and Facebook get it in the first comment, under the page's own name. Threads, Bluesky, Telegram, Discord and WhatsApp get it at the end of the text, above the hashtags. On Pinterest it becomes the pin's link. Instagram and Google Business get none. **X** has its own tick, because X charges $0.20 for a post with a link instead of $0.015, taken from your Zernio balance.\n\nYou see the link in the post's preview and on Approvals before it goes out, and can change it there. Posts already written stay as they are. A post that shares an article or a feed item keeps its own link. If a page is later taken off your website, the page for every other post stands in, and the card says so.\n\nYour own posts are never changed. In Compose, **Add link** offers the same pages.",
        links: [{ label: "Automatic posts →", href: "/setup/automation/posts#posts-lead-to" }],
        tags: ["link", "website", "traffic", "visits", "first comment", "topic", "landing page", "url", "engine", "x", "price"],
      },
      {
        q: "Are our posts labelled as made with AI?",
        a: "As the workspace's **Made with AI** dial says — under Settings → Automation, in the Social posts card, or on the Settings list. Three choices: **Off** (no post is labelled), **Posts the engine wrote** (the suggested setting, and what applies until an admin changes it) or **Every post**.\n\n· **Posts the engine wrote** means the engine's own posts, Elsie's, Caption Studio's and those an AI app made. Not a person's own posts, CSV imports, RSS feed posts or Producer Studio's videos. An evergreen repost follows the post it repeats.\n· The label is each network's own, set through Zernio where it passes one: **YouTube** (altered or synthetic content), **Instagram** and **Pinterest** (AI-generated), **Facebook** (videos only), **TikTok** (videos only, not photo posts), and **X** (posts with a picture or video). LinkedIn and Threads have no such label, so nothing is set there.\n· The networks' labels are about the pictures and video. A post the engine wrote that carries your own photo is still labelled under *Posts the engine wrote*. Choose Off if you'd rather decide post by post.\n· The TikTok card's own AI-generated tick still labels that TikTok post, whatever the dial says.",
        links: [{ label: "Settings → Automation →", href: "/setup/automation" }],
        tags: ["made with ai", "ai label", "ai-generated", "label", "disclosure", "synthetic", "instagram", "tiktok", "youtube", "facebook", "pinterest", "x"],
      },
      {
        q: "What is Caption Studio?",
        a: "The team's caption prompts, run inside Publisher instead of a chat window — written for the workspace you're in, using its profile, audience, brand rules and tone. It is **Social posts → More → Captions**: a chip for each kind of run at the top, the work on the left and the batches beside it.\n\n· **Special days** — one month at a time (← → beside its name, and a line counting its days, the ones picked and the dates still to check). Each day is a row: **Pick** marks a day the client picked (who picked it shows beside it), and **Edit** opens its date, its note and **Date checked**, with Save and Delete. **Add days** holds the ways to fill a month: one day, a pasted list (one per line, with its date), the **holiday library** — US, UK, Canada, Australia and international days, each dated by its rule, like “fourth Thursday in November” — and a copy of last year's days, marked **check the date**. The library opens by itself on a month with no days. Days already behind you are marked **passed**. Then **Write captions for N picked days**: one caption each, scheduled for the day itself, with notes for the whole month if you want them.\n· **Weekly campaign** — new posts in the style of the campaign's previous captions, never a copy.\n· **From image descriptions** — one caption per picture, from its description (upload, or pick from Media).\n· **Event countdown** — a dated series from announcement to event day and the thank-you.\n\n**Batches**, beside the work, lists the latest runs with how many captions each holds and whether it is still in review: open one to edit, check its flags, then schedule, queue or keep as drafts. Every caption has a header, the caption and exactly two hashtags, plus a short version for X. The app flags what breaks the house rules (missing hashtags, “Today we celebrate…”, repeated openings or emojis, too close to another caption) for you to fix — it never rewrites them by itself; **Rewrite this one** writes a single caption again, different from the rest, when you ask. Nothing reaches the queue until you save the batch. Viewers see the batches; writing needs an editor or admin.",
        links: [{ label: "Open Captions →", href: "/social/captions" }],
        tags: ["caption", "captions", "holiday", "special days", "campaign", "countdown", "ai writer"],
      },
      {
        q: "Why does a caption stay in its batch and say nobody gave the AI this?",
        a: "Because it states a figure, a study, a quotation or a customer's result that is neither in what you typed for it nor on **Brand**. An AI often adds one from memory, and a batch goes out at one press.\n\nThe sentence is shown above the caption. You can:\n\n· tick **It's true, keep it**, if you know it is\n· change or remove the sentence; what you type yourself is yours and isn't asked about\n· press **Rewrite this one**; the AI is told to leave it out\n\nUntil then that caption stays in the batch, whichever button you press, and the others go on. Dates and times of an event, and figures from its details or a day's note, are not asked about. If a figure comes back in many captions and is true, put it on **Brand**.\n\n**Draft this post**, the other draft buttons and **Tailor per network with AI** in Compose name such sentences too, beside the text, before you press Use it. They hold nothing back.",
        links: [{ label: "Open Captions →", href: "/social/captions" }, { label: "Open Brand →", href: "/brand" }],
        tags: ["caption", "captions", "figure", "statistic", "made up", "invented", "true", "source", "batch", "stays", "draft this post", "tailor"],
      },
      {
        q: "Why do Caption Studio drafts keep a date?",
        a: "Because a holiday post has to go out on the holiday. Under full autonomy the engine gives every draft *without* a time the next free slot — which would send Halloween's post on whichever day had room. A draft that keeps its proposed time is never queued that way; schedule it, or open it and change the time, when you're ready.",
        links: [{ label: "Social posts → Drafts →", href: "/social/drafts" }],
        tags: ["drafts", "autonomy", "special days", "date"],
      },
      {
        q: "I moved a post back to drafts — will the engine send it anyway?",
        a: "No. A post a person parks is **held**: Move to drafts, Cancel, Save as draft in the composer, or **Hold** on Drafts. Under full autonomy the engine gives drafts without a time the next free slot within about half an hour — but never a held one, and **Queue all** leaves held drafts too. Held drafts wear a **Held** chip on Drafts. Queueing or scheduling one yourself lets go of the hold, and so does **Let go**. Drafts the engine wrote itself (auto-generated, RSS, captions) aren't held — under full autonomy they're meant to go out.\n\nIn the composer, **Make this my default** remembers which accounts you post to, so new posts start with them ticked — just for you.",
        links: [{ label: "Social posts → Drafts →", href: "/social/drafts" }],
        tags: ["drafts", "hold", "held", "autonomy", "move to drafts", "default accounts"],
      },
      {
        q: "Will I lose a post I'm writing if I switch to another tab?",
        a: "No. **Compose** and the post editor keep what you're writing in this browser as you type. Go to Queue, Sent or another section and come back, and it's there as you left it, with a line saying so and **Discard it** if you'd rather start again.\n\n· **What comes back:** the words, the ticked profiles, each network's own text and first comment, the time, the category, Topic and campaign, and pictures already in Media or made by AI. A **file from your computer** can't be kept by a browser: the line says how many to add again.\n· **After you send:** a post that went out, was queued or was saved is not kept. One that came back with an error is: it reappears in Compose as you sent it.\n· **Opening Compose from a template or a picture:** your other post isn't put over it. The line offers it (**Open it instead**), and it's kept until you change the new one.\n· **Editing a post:** your unsaved changes come back only onto the post as it was. If it was changed since — saved, sent, or edited by someone else — they're let go, and the editor says so.\n· It's kept on this computer and this browser only, for you in this workspace, for 7 days.\n\nMoving between sections, the page you're on stays until the next one is ready (the tab or rail entry you pressed lights at once). A post's editor shows under the tab you opened it from, such as Queue.",
        links: [{ label: "Social posts → Compose →", href: "/social/compose" }],
        tags: ["lost", "lose", "kept", "keep", "draft", "compose", "switch tabs", "unsaved", "restore", "editor", "white", "loading", "blank"],
      },
      {
        q: "Do I lose what I typed if I open another page before saving?",
        a: "No. What you type is kept until you save it, and it's back in its box when you open the page again. A line at the top names the boxes, with **Discard it** if you'd rather have what was saved.\n\n· **Where:** Brand, a channel's page, an article's title, search texts and settings, the answers to its questions (in the Inbox too), comments, ideas, experts, tone and motifs, scripts, captions, the wiki, and the box you write to Elsie in.\n· **When a save is refused:** your words are back in the box, so you can fix them and try again.\n· **When someone else saved the same box meanwhile:** theirs stays. Your words are shown at the top of the page to copy, until you close the line. On Brand and a channel's page, press **Show what you had typed there**.\n· **How long:** until you close the browser tab or sign in as someone else. Pasted words stay; a file you chose has to be chosen again. Passwords and keys are never kept.",
        links: [{ label: "Brand →", href: "/brand" }],
        tags: ["lost", "lose", "typed", "unsaved", "kept", "keep", "restore", "discard", "back", "form", "box", "answer"],
      },
      {
        q: "How does the social approval workflow work?",
        a: "Turn on **Require approval** under Settings → People and posts by non-admins are **held as drafts** until an admin approves them — held posts cannot be sent, scheduled, queued or dragged onto the calendar, and the server enforces that, not just the buttons. Admins review them on **Social posts → Approvals**, one post open at a time, with Approve, For a time…, Request changes (with a note) and Ask a client; approving honors the time the author asked for if it's still in the future. Authors are notified of decisions, and editing a sent-back post resubmits it automatically.",
        links: [{ label: "Social posts →", href: "/distribute" }, { label: "Notifications →", href: "/notifications" }],
        movedFrom: ["videos"], // under Videos until 2026-12-07; its old link still opens it
        tags: ["approval", "review", "workflow", "permissions", "social"],
      },
      {
        q: "Can I give a client one page for everything?",
        a: "Yes. Settings → **Clients** (admins) → **Add a client**: a name, and an email if you want them emailed. They get **one link that stays the same**, opening a page in your colours and logo, with no account needed.\n\n· **What waits for them** — every post and article you've sent them, the soonest planned first. They press **Read and answer**, then **Approve** or ask for changes with a note, and land back on their page for the next one.\n· **Your reports** — the ones you ticked for them, to read or download as a PDF.\n· **What you answered** — their last ten answers.\n\n**Sending things to their page.** Tick them on the client under **Waiting here, with no client yet**, or pick the client in **Ask a client** on a post or an article. Nothing appears there by itself, so a client never sees what you haven't sent. Each has 3, 7 or 14 days for an answer; after that it leaves their page, and the engine no longer waits for it. **Take back** removes one early.\n\n**Telling them by email.** Off until you tick **Email them when you send them something** on the client and press Save; it needs their email address. About five minutes after you send, they get one email with their link; several things sent together make one email, and anything you take back in time isn't mentioned. They get one reminder in the last day before it runs out, if they haven't answered. It covers only what you send after ticking it. The client shows whether the last email went; one that didn't isn't tried again, and the admins are told, so send the link yourself. Without the tick they see things when they open their link.\n\n**Reports by email.** With an email on the client, tick them in the report's **Email this report on a schedule**.\n\n**If the link reaches the wrong person,** press **Make a new link**: the old one stops at once and what waits moves over. **Remove this client** ends everything. Every admin is told when a client's email address is set or changed.",
        links: [{ label: "Clients →", href: "/setup/clients" }],
        tags: ["client", "clients", "remind", "reminder", "notify", "page", "portal", "one link", "approval", "report", "no account", "email", "share"],
      },
      {
        q: "Can a client approve a post without an account?",
        a: "Yes — while this workspace reviews posts, open the post on **Social posts → Approvals** and press **Ask a client** (admins): say who it's for and how long the link stays open (3, 7 or 14 days), then copy the link that appears on the post and send it. For a client with a page of their own (Settings → Clients), pick their name instead: the post shows on that page and there is no new link to send. Every link sent, open or closed, is listed under **Links sent to clients** at the foot of the list. Your client sees that one post as each network will get it — the text, pictures, videos (they can play them), titles and first comments, the accounts it goes to and when; where a network has its own text or files, each version is shown under its accounts — in your colours and logo, and answers **Approve** or **Ask for changes** with a note. Their answer goes through the same path as your own buttons (an approved post is scheduled or queued as usual; changes go back to the author with the note), it's recorded as theirs, and your team is told. Each link takes one answer, then closes; it also closes on its date or when you turn it off.",
        links: [{ label: "Approvals →", href: "/social/approvals" }],
        movedFrom: ["reports"], // under Reports until 2026-12-07; its old link still opens it
        tags: ["client", "approval", "approve", "link", "no account", "share", "review"],
      },
      {
        q: "How do RSS feeds work?",
        a: "Social posts → **RSS**: paste a feed address (most end in /feed, /rss or .xml). Publisher reads it about once an hour, and each new item becomes either a **social idea on the board** — waiting for someone to approve it, and drafted with its link when it is — or a **draft post** (title and link). On a workspace with full autonomy on, drafts go out on their own, and the page says so.\n\nThe first read brings in at most five items from the past week, so following a busy feed can't flood the board.\n\nThe page lists the feeds you follow, each with its state — **Following**, **Paused** or **Last read failed** — how many items it has seen and when it was last read. Press one and it opens beside the list: **Check now**, **Pause** / **Resume** and Delete (editors and admins), its address with the last error if a read failed, what new items become, its filters, and **Its latest items**, each with what became of it — an idea on the board, a draft, skipped (and the word that skipped it), or seen and not brought in. **Follow a feed** opens the form for a new one.",
        links: [{ label: "Open RSS →", href: "/social/rss" }],
        tags: ["rss", "feed", "blog", "news", "auto post"],
      },
      {
        q: "What is the media library?",
        a: "Social posts → **Media** keeps images and videos for reuse — everything you upload in Compose lands there too. It shows the library as a grid, newest first (the newest 120; a line under the grid says when there are more), and **Add to the library** uploads up to 20 at once (images up to 15 MB, videos up to 60 MB; a video's length and frame size are read when it's stored). **Press a picture** to open it beside the grid: see it whole (a video plays), give it a **name** and a **description** and press **Save**, **Use in a new post**, or **Delete** (it asks first). A picture uploaded in Compose says **No name yet** until you name it. **Tick** pictures on the grid and a bar appears with **Use in a new post** (a post takes the first 4). **Write captions from their descriptions** opens Caption Studio, which writes one caption per picture from its description. Deleting a picture or a video from the library never removes it from posts that used it; one still waiting goes out with it. Viewers can look but not change anything.",
        links: [{ label: "Open Media →", href: "/social/media" }],
        tags: ["media", "library", "images", "videos", "upload", "name", "description", "grid", "watermark"],
      },
      {
        q: "How do I post to several networks at once?",
        a: "Social posts → **Compose**: write the post once, tick the accounts, and send or schedule. Each account shows its own character count against its own limit, and you can override the text or image per network where it matters — the rest inherit what you wrote.",
        links: [{ label: "Open Social posts →", href: "/distribute" }],
        tags: ["social", "composer", "publish", "cross-post", "multi-network"],
      },
      {
        q: "Can I describe a post's pictures for people who can't see them?",
        a: "Yes. In **Social posts → Compose**, and when you edit a post, **What the picture shows** has a box for each picture. People who use a screen reader hear those words in place of the picture, on Instagram, Facebook, Threads, X, LinkedIn, Bluesky and Pinterest. Many schools, public bodies and their contractors are required to give them.\n\n· **Type it**: what is shown, in a sentence or two, with any words that stand on it. At most 500 characters.\n· **Describe it** has an AI look at the picture and suggest the words. Read them before you send: it can be wrong. It needs a Google or OpenAI key.\n· **Already filled in** are slides made from an article, the headline set on a branded picture, and the description a picture has in **Media**.\n· The words stay with the picture: use it in another post and they come along. Change them there and they change for every post that hasn't gone out.\n· An empty box sends nothing. A post the engine writes gets only the headline set on its picture, so open it to add more.\n· **Preview as posted** shows under the post what is read out, and a client who approves the post sees it too. Instagram takes no words on a Story or a Reel, and videos have none.\n\nChanging the words of a post that was approved sends it for approval again, where posts need approval.",
        links: [{ label: "Compose", href: "/social/compose" }],
        tags: ["alt text", "accessibility", "screen reader", "blind", "describe", "picture", "image description", "ada", "section 508", "wcag"],
      },
      {
        q: "Can I see a post the way it will look on each network?",
        a: "Yes. In **Compose**, or when editing a post, press **Preview** (above the text) or **Preview as posted** (under the networks). A window opens with a tab for each network you've ticked, or every connected network when none is ticked yet. Each tab draws the post the way that network does: its colours and layout, your logo and account name, the caption cut off behind “more” where the network cuts it, links and hashtags written the way it writes them, pictures cropped to its shapes, and the first comment under the post. A link in a post with no picture becomes the linked page's card (its picture and title) on X, LinkedIn, Facebook, Threads, Telegram, WhatsApp, Discord and Reddit. Bluesky shows a card only when the sending app builds one. A Story or Reel shows full-screen. **Phone** and **Wide** change the width.\n\nThe text is exactly what will be sent: links carry their tracking tags, and links you move to the first comment show there. The network still draws the final pixels in its own fonts, and it may keep an older copy of a linked page's card for a while. A saved post's own page has **Preview as posted** too: for a post that has gone out it shows what was sent to each network.",
        links: [{ label: "Open Compose →", href: "/social/compose" }],
        tags: ["preview", "social", "composer", "look", "linkedin", "instagram", "x", "facebook", "link card", "see more"],
      },
      {
        q: "Can it suggest hashtags for a post?",
        a: "Yes. Under the post's text, **Hashtags** suggests up to twelve once the post has a sentence or two, or a Topic. They're picked for your brand (from your brand facts and the hashtags in your saved hashtag sets, which come first and keep their spelling), for the post's Topic and for what the post says. Click a chip to add it at the end of the post (click again to take it out), or press **Add top N**. N is the number that reads well on the networks you've ticked, e.g. one for Threads, one or two for X, about three for LinkedIn, up to eight for Instagram. **Refresh** asks again. Nothing is added until you click, and with no AI model set up nothing is suggested. Posts the app writes by itself (from approved ideas, or from your Topics each week) end with hashtags picked the same way: your saved hashtags first, then the Topic's, as many as the networks they go to read well. They're kept to a length every network takes, with every sentence whole: a post that comes back too long is rewritten shorter once, otherwise its closing sentence is left out, and one that still can't fit isn't saved.",
        links: [{ label: "Open Compose →", href: "/social/compose" }],
        tags: ["hashtag", "hashtags", "tags", "brand", "topic", "social", "suggest"],
      },
      {
        q: "How do I add a link to a post?",
        a: "Type or paste it into the text, or press **Add link** above the text: paste any address, or pick one of your published articles from the list. The list offers only articles with a web address saved in Publisher (one published to your site through Publisher, or marked published with its live link), and says so when none has one. An admin can add a missing address with **Add live link**, under Articles or in the article's **Going out** group. The link goes where your cursor was, or at the end (above a closing line of hashtags). Link tagging and “Move links from the caption to the first comment” apply to it when the post goes out. **Preview** shows the card the networks will make from it.",
        links: [{ label: "Open Compose →", href: "/social/compose" }],
        tags: ["link", "url", "article", "social", "card", "add link"],
      },
      {
        q: "What are queue slots, and why use them instead of picking a date?",
        a: "Slots are your standing publishing times — say 09:00 Monday to Friday. Queue a draft and it takes the next free one, so you are not choosing a date for every post. If every slot in the horizon is taken the app tells you rather than inventing a time, and pausing a slot never un-schedules a post already sitting in it.",
        links: [{ label: "Posting schedule →", href: "/setup/schedule" }],
        tags: ["queue", "slots", "schedule", "posting times"],
      },
      {
        q: "Can I dedicate certain slots to certain kinds of content?",
        a: "Yes — give a slot a **category** when you add it on the posting schedule (e.g. *tips* every Tuesday, *promo* on Fridays), and pick the matching **Slot category** on a post in the composer. Queueing then routes each post to its own lane. The matching rule is designed so nothing ever strands: a categorized post falls back to a general (uncategorized) slot when its lane is full, and an uncategorized post takes a general slot first but will use any free slot if that's all there is. Workspaces that never touch categories behave exactly as before.",
        links: [{ label: "Posting schedule →", href: "/setup/schedule" }],
        tags: ["slot", "category", "lane", "queue", "tips", "promo"],
      },
      {
        q: "Why is my scheduled time an hour out?",
        a: "Check the **social timezone** on the posting schedule. Slots are stored as wall clock, not as instants, so 09:00 Tuesday stays 09:00 across daylight saving. Everything is anchored to the workspace timezone; if it is unset the app falls back to UTC and says so in amber.",
        tags: ["timezone", "dst", "wrong time", "schedule"],
      },
      {
        q: "Month view or week view?",
        a: "Month shows coverage at a glance — which days have something going out. Week is a time grid when you care about the hour: drops snap to the half hour and the cell shows the landing time as you hover. **Agenda** lists everything scheduled by day, in the workspace's time zone. The three sit on one line of controls at the top of **Social posts → Calendar**, with the month or week stepper, **Show** and **Filters** (network, category, campaign, and whether proposed and held posts show).\n\n**Press a post** (or Tab to it and press Enter) and it opens beside the grid: when it goes and what it is, its picture and words, where it goes, **Move to** (a day and a time, so dragging is never the only way to move something), **Edit**, **Post now**, and **⋯** for Queue, Cancel (back to Drafts), Duplicate and Delete. The Agenda's posts open there too. A post waiting for approval opens on Approvals instead. Tick several and they move together, by drag or by Move to.\n\n**Drafts with no time** sit in one line above the grid: drag one onto a day (it takes 09:00) or an hour, press it for Move to, or press **Queue all** to fill the free slots.\n\n**Show** picks what is on the grid: **All** adds articles as marks on the day and hour they are due or went out (a mark opens the article and can't be dragged), **Posts** is the posts alone, and **Articles** is the publishing month, where an admin gives an article a date.",
        tags: ["calendar", "month", "week", "agenda", "drag", "move to", "panel", "drafts", "queue all", "filters"],
      },
      {
        q: "A post failed to send. What now?",
        a: "The message after **Post now**, **Publish now** or **Retry** says what each network answered: posted, still being sent, or not posted and why. **Sent** keeps the same record, so a post that reached LinkedIn and failed on X says exactly that. Use **Retry** on the failed target — it re-sends only that one. Duplicate sends are guarded four ways, so a retry cannot double-post.\n\nA network that hasn't finished with the post is not a failure: Instagram can take a few minutes with a picture. That network shows **sending**, the post stays under **Publishing now**, and there is nothing to retry — it becomes posted or failed by itself when the result is in. If no result arrives within a day it is marked failed with a note that it may have posted, so check the network before you retry.\n\nWhen a send gets no answer at all (it timed out), the post says it **may have posted**. Publisher then looks it up in Zernio's own list of posts, by itself within a few hours, or at once with **Ask Zernio** on the post's page. If Zernio has the post, each network takes the outcome Zernio recorded, with its link. If Zernio provably doesn't have it, the post says it did not go out and Retry is safe. If Zernio's list can't settle it, nothing changes and the warning stays.",
        tags: ["failed", "retry", "history", "error"],
      },
      {
        q: "Are my links tracked?",
        a: "Links are tagged with UTM parameters **at send time**, per network — so the same post arrives as utm_source=linkedin on one and utm_source=x on another, and your analytics can tell them apart. Tagging happens on send, not while you write, so re-editing a draft never accumulates parameters, and links you already tagged yourself are left alone.",
        tags: ["utm", "tracking", "links", "analytics"],
      },
      {
        q: "Can I edit a social post after writing it?",
        a: "Yes — **Edit** appears on any post that hasn't been sent (drafts and scheduled). It opens the full composer with everything already filled in: base text, per-network variants, targets, topic and time. Saving **never sends** — you choose \"keep as draft\" or \"schedule\", and publishing stays a separate, deliberate act from the queue. Once a post has actually gone out it can no longer be edited, because the record has to keep saying what really was published; duplicate it instead. Images stay as they are unless you tick remove or attach new ones. Saving takes you back to the list you opened it from — **Queue** or **Drafts**, with your filters, page and ticks as you left them — or to the **Calendar** when you started there.",
        links: [{ label: "Social posts →", href: "/distribute" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["social", "edit", "draft", "reschedule", "scheduled"],
      },
      {
        q: "How does the Social posts Overview work?",
        a: "It is the stage's front page: what is coming up and what needs you, on one screen.\n\n· **The top line** says when the next post goes out and how many are in the queue, with **New post** (editors and admins) — filled only when nothing needs fixing.\n· **Five figures**: scheduled, drafts, replies waiting, published in the last 30 days, and free posting slots in the next 7 days (a dash when no slots are set; amber when none is free). Each opens its list — Queue, Drafts, Engage, Social performance, Settings → Schedule — for whoever can open it.\n· **Needs you** lists what stops posts going out — no publishing key, an account to reconnect, failed sends, a post that needs a picture — each with its fix; the first one you can fix is the one filled button. **Worth knowing** follows: things to look at that stop nothing. With nothing waiting, it says so.\n· **Next in the queue** shows the next five sends, each with Open, and **All N in Queue**.\n· Beside them: **Accounts** (one that can't post right now is red — hover it for why; admins get Manage), **Recently published** (the last five, with Sent) and **Replies** (how many messages and comments wait, with Engage).",
        links: [{ label: "Open Social posts →", href: "/distribute" }],
        tags: ["overview", "social posts", "needs you", "next in the queue", "accounts", "recently published", "replies", "free slots", "figures"],
      },
      {
        q: "How do Queue, Sent and Drafts work?",
        a: "They are one list, laid out the same way on each tab.\n\n· **The top line** says what the list holds, with one button: **New post** (editors and admins).\n· **The line under it** finds posts: a search box (press Enter), a chip for each kind with how many there are (on Queue *Queued (took a slot)* and *Scheduled (chosen time)*; on Sent *Posted*, *Partly posted*, *Failed* and *★ Top performers (90 days)*; on Drafts *Draft*, *Awaiting approval* and *Changes requested*), **Filters** (Category, Social profile and Source, folded until you open it) and the **Order**. The counts follow the search and the filters. Each choice keeps the others; **Clear** resets them, and the address keeps them, so a filtered list is a link.\n· **Queue and Sent come in weeks**: This week, Next week or Last week, then each week's dates. Drafts is one list, newest first.\n· **Each row** shows the post's first line as its title when it is short, two lines of the text, who added it and where it came from; then its accounts, its category, and when it goes out or went out. Sent adds the results: impressions, engagement and clicks.\n· **⋯ on a row** holds everything you can do to that post: Edit (or Open the post's page once it has gone), Earlier and Later (swap times with the post above or below, on Queue in its natural order), Hold or Let go (Drafts), Retry the networks that failed, Publish now, Move back to drafts, Duplicate or Repost, Make evergreen or Stop recycling, and Delete, which asks first.\n· **Tick posts** on Queue or Drafts and a bar appears over the list with what you can do to all of them (shift days, move to a day, re-slot, shuffle, add to the queue, hold, delete). It stays under the tabs while you scroll.\n· **On Drafts**, a draft the networks would refuse says so on its row (\"Instagram needs an image\", \"too long for X\"), with **Fix it in the editor** and why each network refuses it. These are the same rules a post is checked against when it is scheduled.\n· **More than 40 posts** page at the foot: **← Sooner / Later →** on Queue, **← Newer / Older →** on Sent and Drafts (they swap when you reverse the order).\n\nViewers see the lists without the ticks, the ⋯ menus and New post.",
        links: [{ label: "Open the Queue →", href: "/social/queue" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["queue", "sent", "drafts", "list", "filter", "filters", "search", "order", "week", "menu", "bulk", "pager", "results", "problem", "refuse"],
      },
      {
        q: "Why is a post held for a brand rule?",
        a: "Because it breaks a rule your company wrote. Publisher reads every social post against your **Tone guardrails** (Brand → Tone & motifs) before it goes out: the post, each network's own version, first comments, titles, and the words on its pictures, such as slides or a headline. One that breaks a rule waits on **Approvals** instead of going out, with the rule and the words that break it. The Inbox shows it too.\n\n· **Change the words**, and within a minute or two of passing it goes back to its time by itself. While posts here need approval, it waits for an admin instead.\n· **Approve it as it is.** An admin's yes stands, until the words or the rules change.\n\nPosts are read ahead of time, within a minute or two of being scheduled. An admin who presses Post now isn't stopped. The posts the engine writes are rewritten once first, and held only if they still break a rule.\n\nWith no rules written there is nothing to check. If the AI provider doesn't answer, a post goes out at its time without the check, and the audit log says so. An admin turns the check off in **Settings**, under Brand check. The same switch covers articles.",
        tags: ["brand check", "brand rules", "guardrails", "held", "breaks a rule", "banned words", "compliance", "tone"],
        links: [{ label: "Write your rules →", href: "/blog/brand?show=kit" }, { label: "Approvals →", href: "/social/approvals" }],
      },
      {
        q: "Why does an article say it breaks a brand rule?",
        a: "Because it breaks a rule your company wrote under **Tone guardrails** (Brand → Tone & motifs). An article in review or at final approval is read for what it means, not only for exact words: its title, its text, and its search and share descriptions. The article's page shows the rule and the sentence, under **Before it goes out**, and the article isn't published while it stands.\n\n· **Change the words** and press Save. Once the words are gone the check passes, and the new text is read again within a few minutes.\n· **Override the checks.** An admin can let the article through as it is. That stands until the text changes.\n\nAn article that hasn't been read yet is read right before it is published. If the AI provider doesn't answer, the article isn't held for that, and the audit log says it went out unread. With no rules written there is nothing to check. An admin turns the check off in **Settings**, under Brand check.",
        tags: ["brand check", "brand rules", "guardrails", "article held", "breaks a rule", "compliance", "tone"],
        links: [{ label: "Write your rules →", href: "/blog/brand?show=kit" }, { label: "Articles →", href: "/publish" }],
      },
      {
        q: "How does the Approvals screen work?",
        a: "It lists the posts held for review and opens one beside them.\n\n· **The list** has two parts: **Waiting for approval**, then **Sent back for changes**. Each runs soonest asked-for time first; posts with no time ahead follow, oldest first. A row says who wrote the post, the time asked for and its networks.\n· **The open post** says who wrote it, when, the time asked for and its category, then the decisions (admins): **Approve** keeps the time asked for (or takes the next free slot when Queue on approval is on); **For a time…** approves it for a time you pick; **Request changes** sends it back with a note; **Ask a client** makes a link for someone without an account. Deciding a post opens the next one.\n· **Under them** the post is drawn as each network will show it, a tab per network, and then its comments, where the author and the reviewers talk.\n· **⋯** holds Edit and resubmit, Duplicate to drafts and Delete.\n· **Several at once**: tick them, or Select all, and a bar appears at the foot of the window, under the list, with Approve and Request changes.\n\nA post sent back shows its note with **Edit and resubmit**; saving it asks for approval again. Editors see every held post and its comments, and decide nothing.",
        links: [{ label: "Open Approvals →", href: "/social/approvals" }],
        tags: ["approvals", "approve", "review", "held", "request changes", "for a time", "client", "bulk", "preview", "comments", "sent back"],
      },
      {
        q: "What does Write a reply do in Engage?",
        a: "It suggests an answer to the message, comment or review you have open. Nothing is sent: you read it, change it and press **Send** yourself.\n\n· **What it reads** — the conversation, your Brand page and its documents, your experts' answers and your saved replies. These go to the AI model your workspace writes with, and only when you press the button. For a comment, press **Answer** under it first.\n· **What it should say** — type a wish beside the button, such as \"say we're closed until 5 January\". Without one it answers what they asked.\n· **If you already typed something**, the button says **Improve my reply** and keeps what you said.\n· **They also asked** lists questions that nothing you wrote down answers. The reply says you will find out.\n· **Check this before you send it** names a price, date, time, address, link or promise that your company never wrote down. What the other person claims doesn't count as proof.\n· **Put it in the box** fills the reply box, where you can still change every word. **Discard** leaves the box as it was.\n\nThe more Brand and your saved replies say, the more it can answer: opening hours, prices and return rules are good ones to add.",
        links: [{ label: "Open Engage →", href: "/social/engage" }, { label: "Open Brand →", href: "/brand" }],
        tags: ["engage", "reply", "draft", "ai", "answer", "message", "dm", "comment", "review", "write a reply", "suggest"],
      },
      {
        q: "How does the Engage screen work?",
        a: "It is one list of everything that can be answered, with the one you open beside it.\n\n· **The list** holds direct messages, the comments on your posts and reviews, newest first. Chips at the top show **All**, **Messages**, **Comments on posts** or **Reviews**, each with how many still ask for an answer; **Assigned to me** keeps the threads given to you, and **Network** shows one network. A row says who wrote (or which post), the last words, when, and its state (a post with a new comment shows that comment and moves up): unread, read, who has it, a reply waiting for approval, a saved draft, replied.\n· **Press a row** and it opens beside the list with its reply box. A thread is read from the network when you open it, so nothing is fetched until you look. The head of the open item has **Open on** the network, **Assigned to**, **Mark read** and **Set aside**.\n· **What each network exposes** (on the top line) says which networks can't be read: X has no inbox through Zernio, LinkedIn and YouTube have comments but no messages. A network that can't be read says so in the list instead of looking empty.\n· **Set aside** closes the item and folds it under **Set aside** at the foot of the list, with who set it aside and why; **Bring back** returns it. When something new arrives in a thread you marked read or set aside, it comes back to the list by itself and says **new since you last looked**. Setting aside is never a delete: a review stays public, a message stays in the other person's inbox.\n· **The top line** says when the lists were read (they are kept between visits for speed) with **Refresh now**, and what arrived while nobody looked, with **Mark all seen**.\n\n· **Answer one comment** — inside a post's comments, press **Answer** under one and your reply goes under it, on every network that allows it. Without it, the box posts a new comment on the post. The line by the box says which of the two it will do.\n· **Write a reply** has the AI suggest an answer; **What does Write a reply do in Engage?** says how.\n· **What you type stays** in this browser tab until it is sent: a reply the network refused is back in the box to try again, and one half written is still there after you look at another thread.\n· **YouTube comments** are here since 25 December 2026, for a channel connected under Settings → Connections with the other profiles.\n\nEvery button brings you back to the same view with the same item open, and says what happened.",
        links: [{ label: "Open Engage →", href: "/social/engage" }],
        tags: ["engage", "inbox", "messages", "dm", "comments", "reviews", "reply", "set aside", "assigned to me", "network", "refresh", "unread"],
      },
      {
        q: "Do ticked posts stay ticked when I switch tabs?",
        a: "Yes. On **Queue**, **Drafts**, **Approvals** and the **Calendar**, the posts you tick stay ticked while you look at another tab, open a post's editor or go to the list's next page, for as long as this browser tab stays open.\n\n· **Each list keeps its own ticks.** A draft you tick and then add to the queue arrives in the Queue unticked; a post that's sent, deleted, approved or moved out of a list drops out of its ticks.\n· **The bulk bar counts them** (on Queue and Drafts it appears once something is ticked), and says how many aren't on this page (another page, or hidden by the filters). Its buttons act on all of them, so check that number before you press one.\n· **Clear** unticks the whole list.\n· An action that leaves the posts where they are (**Shift days**, **Hold**, a drag on the Calendar) keeps them ticked, so you can do it again.",
        links: [{ label: "Open the Queue →", href: "/social/queue" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["tick", "ticked", "select", "selected", "selection", "bulk", "queue", "drafts", "tabs", "lost", "calendar", "approvals"],
      },
      {
        q: "What are campaigns (Settings → Schedule)?",
        a: "A campaign is a named series of posts — “Q3 product launch” — that can carry its **own utm_campaign tag**, so analytics reports the series as a series instead of one undifferentiated stream. Admins create campaigns under **Settings → Schedule** (name, tag, color); anyone composing a post can then pick one. Archiving a campaign keeps the tag on everything already sent but removes it from the picker; deleting one keeps the posts and just unlinks them.",
        links: [{ label: "Social posts →", href: "/distribute" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["campaign", "series", "utm", "social", "grouping"],
      },
      {
        q: "How can our own people like and share our posts?",
        a: "Open **Social posts → More → Team sharing** (or **Share with your team** on Sent). It lists your ten newest posts of the last 30 days that can be opened on their networks.\n\n· **One link for everybody** — an admin presses **Make the link**, copies it and sends it to the team. It opens a page with your ten newest posts, each with a button to the live post on LinkedIn, Facebook, X and the others. No account is needed, and new posts appear by themselves. People like, comment or repost there, from their own accounts.\n· **One post** — **Copy a message for your team** gives you a few lines with that post's addresses, to paste into your team's chat.\n· **Share the page it links to** — when a post links to a page, the team's page also offers that page to share in one's own words. Those visits show as **Your team** in an article's Results, apart from the visits your posts brought.\n\nPublisher sends nothing and likes nothing by itself. Never listed: a story, a Trial reel, a TikTok that isn't for everyone, and a Discord, Telegram or WhatsApp message, which may be for members only. An admin can **Leave it off** for a single post (its evergreen repeats stay off too), and under **Replace it or turn it off** make a new link, for example when somebody left the company.",
        links: [{ label: "Open Team sharing →", href: "/social/team" }],
        tags: ["team", "employees", "colleagues", "share", "repost", "like", "advocacy", "link", "social"],
      },
      {
        q: "What does “evergreen” mean on a social post?",
        a: "An evergreen post is one you're happy to re-share on a cycle. Once it has actually been posted, and its cooldown (default 30 days) has passed, the scheduler can **clone it into a free queue slot** — the clone appears in the queue like any scheduled post and can be edited or cancelled before it goes. Recycling only happens when **evergreen auto-fill** is switched on under Settings → Automation (it's off by default — automatic posting should never be a surprise), only fills slots in the next 7 days, and skips accounts that are no longer connected.\n\n**Social posts → More → Evergreen** lists the posts set to repeat, with a chip for each state and its count: **Due**, **Cooling down**, **A copy queued**, **Not sent yet** and **Done**. Press one to open it beside the list: **Every (days)**, **Until** a date, **At most** so many times, and other wordings the copies take turns with (separated by a line holding only ---), then **Save**; **Stop recycling** takes it off the list, and **Open the post** goes to the post itself. At most five copies go out a sweep, one in flight per post. When due posts can't go out — posting is paused, no posting slots are set, or the next 7 days have no free slot — the page says why above the list and each due post reads **Due — waiting for a free slot**: resume posting, add posting slots under Settings → Schedule, or wait for the queue to clear.",
        links: [{ label: "Open Evergreen →", href: "/social/evergreen" }, { label: "Settings → Schedule →", href: "/setup/schedule" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["evergreen", "recycle", "queue", "auto-fill", "social"],
      },
      {
        q: "Where do the images on my social posts come from?",
        a: "Any image you attach in the composer is used as-is. A post composed **without** one gets an image **generated automatically** in the background by your workspace's image provider (the AI derives it from the post's text, square when Instagram/Pinterest are targeted, wide otherwise) — it lands on the post within a minute or so, well before a scheduled send. Two honest rules: your own attachment always wins over generation, and if the workspace has no real image provider the post simply stays text-only — the mock never fakes it with a stock photo. Turn the default off per workspace under Settings → **Automation** (\"Auto-generate an image\"); note real renders cost the provider's per-image fee. The style the pictures are made in, and the branded frame on them, are under **Brand → Post images**.\n\nPosts the app writes by itself (from ideas, from your Topics each week, and article shares) go to Instagram and Pinterest too when a picture is coming — auto-image on and a real image provider set up. Such a post waits for its picture before it's sent, up to 15 minutes past its time; if the picture can't be made, those two networks fail with the reason and the others still go out. TikTok and YouTube are left out of the app's own posts: TikTok needs a person to choose who can see each post, and YouTube needs a video.",
        links: [{ label: "Social posts →", href: "/distribute" }, { label: "Settings → Keys →", href: "/admin/api-keys" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["auto-image", "image", "generate", "thumbnail", "social", "media"],
      },
      {
        q: "How do I change the style of post images, or put our branding on them?",
        a: "Under **Brand → Post images** an admin picks the **style** every post picture is made in: *Editorial* (one strong visual idea, the look images had until now), *Real people* (candid photos of people at work), *Illustration*, *3D render*, *Bold graphic*, or *Mix*, which uses a different style each time (the one used longest ago). In Compose, the style menu next to **AI image** can use another style for one image.\n\nThe same section sets a **branded frame**: *Footer* (a strip in your brand colour with your logo, @handle, the icons of your connected networks and your website), *Headline + footer* (a short headline over the top of the picture, plus the strip) or *Headline band* (a solid band with the headline, the picture below, plus the strip). The picture beside the groups shows the frame you picked with your own logo and colours, as you change them. The colours are those under Brand → Colours and type; the handle and website are found from your connected accounts and website unless you type them (the website is under Brand → Company). The headline is written from each post, or typed in Compose next to AI image; a framed image in Compose has a **Headline** button to change it without making a new picture. The AI never draws words: Publisher sets the headline, logo, handle and address itself, so they're never misspelled. Images already made keep the frame they had.\n\nYour own photos can wear the frame too: in Compose, a photo you attach, a picture from Media, or an AI image made without the frame has an **Add frame** button. It uses the headline typed next to AI image, or writes one from the post; the original photo is kept, so its **Headline** button changes the words later without touching the photo. Videos and animated GIFs can't be framed.",
        links: [{ label: "Brand → Post images →", href: "/brand#post-images" }, { label: "Open Compose →", href: "/social/compose" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["image", "style", "frame", "branded", "branding", "logo", "headline", "footer", "template", "social", "post images"],
      },
      {
        q: "Can it share our articles on social when they're published?",
        a: "Yes, if you turn it on. Under **Settings → Automation**, **Share new articles** says what happens when an article goes live on your site (published to WordPress, marked published with its link, or given its link with Add live link): *Off* (the default), *Draft it for a person* (a post announcing it waits under Drafts), *Queue it* (the post takes the next free posting slot; with no posting slots set up it waits as a draft) or *Post it right away* (it goes out within a few minutes, once its picture is ready). The post is written in your brand's voice with the article's link at the end and your hashtags, and its picture uses your post-image style and branded frame, with the article's title as the headline.\n\nEach article is shared once, by itself only when it went live in the last 7 days, so adding the link to an old article doesn't announce it as new. When posts need an admin's approval, a share waits for it like any other post. Articles that went live before you turned it on aren't shared by themselves. In an article's **Going out** group, **Share on social** says what became of its share; once it's live, **Share it now** writes the post as a draft and opens it for you to read and send (for any published article, however old); while it waits at final approval, **Don't share this one** stops its automatic share (and **Share it when it goes live** undoes that).",
        links: [{ label: "Settings → Automation →", href: "/setup/automation" }, { label: "Articles →", href: "/publish" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["share", "article", "blog", "social", "announce", "publish", "automatic", "promote"],
      },
      {
        q: "Can I import many social posts at once?",
        a: "Yes — **Social posts → Compose → Import from CSV**, one post per row, up to 200 rows. Columns: `text` (required), `scheduledAt`, `networks`, `campaign` (by name), `category`, `evergreen`, `recycleEveryDays`. Rows with a future date are scheduled, the rest land as drafts. A `media` column attaches files already in **Media** by name (several separated by `|`); a network a row can't satisfy — an image for Instagram or Pinterest, a video for YouTube — is skipped for that row with a note rather than being allowed to half-fail later. If approval is required, imported posts wait for it like everything else.",
        links: [{ label: "Social posts →", href: "/distribute" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["csv", "import", "bulk", "social", "schedule", "media"],
      },
      {
        q: "What is link tagging (UTM) under Settings → Schedule?",
        a: "When it's on, links in a post get UTM parameters added **as the post is sent**, using the **network as the source** — so `utm_source=linkedin` versus `utm_source=x`. That's what lets GA4, and the search & traffic panels on **Insights**, tell which network actually drove traffic instead of lumping it all together as referral. Links you already tagged yourself are left untouched, and the text you wrote is stored exactly as written — tagging happens at send, so editing a post can never pile up duplicate parameters.",
        links: [{ label: "Social posts →", href: "/distribute" }, { label: "Insights →", href: "/insights" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["utm", "links", "attribution", "ga4", "social", "tracking"],
      },
    ],
  },
  {
    id: "insights",
    label: "Insights & measurement",
    color: "var(--green)",
    soft: "var(--green-soft)",
    entries: [
      {
        q: "What does Measure show when it opens?",
        a: "**Measure → Summary** is one page for the period you pick (7 days, 28 days, 90 days, 12 months, or **Other dates**); the line under the title says which days, and that every figure is against the same number of days before.\n\n· **Six figures**: search impressions and clicks (Search Console), key events in visits that began on an article (GA4; a site that marks none says so), social engagement (what the networks report for posts sent in the period), followers across your accounts (against the start of the period) and video views (the YouTube audit, as last read). Each shows how it compares with the period before — ▲ or ▼ and a percentage, grey when the change is under 5%, or how many times over once it is ten times the figure before (▲ 210×) — or why there is no figure. Press one to draw it on the chart.\n· **The chart**: a bar a week (or four weeks, for long periods), ending at the latest reading — Search Console runs about two days behind. An empty bar with a dash means nothing was measured that week, not zero. A letter over a bar marks what happened in it: **P** an article was published, **S** social posts were sent, **A** automation was changed, **N** a note of yours.\n· **What worked, and what is slipping**: your best articles by clicks, posts by engagement and videos by views in the period, then every **slipping** article — one whose clicks over the 28 days to its latest reading are down 30% or more on the 28 days before. An article is compared with its own period before; a post or a video with the median one of the period (when the median post earned nothing, the column says \"Median post: 0\" rather than giving a ratio). The chips narrow the table; it downloads as a spreadsheet.\n· Beside it: **Goals** and whether each is on pace, **By channel** (each channel's number, or why it has none), **Keywords that moved** (the latest complete week against the one before, from Search Console) and **Notes on the chart**.\n\nEditors can act on a row: **More like this** asks for a title and makes a new idea, in Ideas under Discovered, whose reason is the numbers it earned; **Make a refresh idea** does the same for a slipping article. Admins set the goals with **Change**.",
        links: [{ label: "Open Measure →", href: "/measure" }, { label: "Reports →", href: "/reports" }],
        tags: ["measure", "summary", "what worked", "slipping", "losing clicks", "more like this", "refresh idea", "goals", "chart", "period", "range", "notes"],
      },
      {
        q: "How do Measure's other pages work?",
        a: "Each is one screen: a line with the page's name, what it shows and at most one filled button, then **chips** that pick what the list shows, and the row you press opens **beside** the list.\n\n· **Reports** — the reports as tiles; chips **All · Stock · Your own**. Editors and admins make one with **New report** (name it, press Create).\n· **Insights** — one part at a time: **Recommendations** (first while any is open; the one pressed opens beside the list with its evidence and buttons, and deciding one opens the next), Pipeline, Momentum, Topics, Distribution & AI, Search & traffic, Social. **Re-check** runs the recommendation rules again.\n· **Article analytics** — the four figures, then chips **All · Below 10th** (a recorded position worse than 10, worst first — refresh candidates) **· Most clicks · Protected · No numbers yet** over one table. An article pressed opens beside it: **Record one day** (one day's figures; a day Search Console or GA4 already recorded is refused, and it says so) and **Protect from rewrites**.\n· **Social performance** — **Pull engagement**, each network's figures over the range, each account's **Followers** and how they changed, then the history with chips **All · Posted · Partly sent · Failed · Sending**, 25 a page; a post pressed opens as its card, with its own buttons.\n· **YouTube audit** and **Site audit** — the figures, then one part at a time by chips (see their own answers).\n· **By Topic** — one table of what each Topic earned; **Compare side by side** at the top; chips **All · Active · Archived** once an archived Topic made something.\n\nWhat you pressed is in the address, so a link or the Back button opens the same view.",
        links: [{ label: "Reports →", href: "/reports" }, { label: "Article analytics →", href: "/blog/analytics" }, { label: "Social performance →", href: "/social/performance" }],
        tags: ["measure", "reports", "insights", "article analytics", "social performance", "by topic", "chips", "record one day", "protect", "pull engagement", "refresh candidates", "top performers"],
      },
      {
        q: "Does Publisher learn from which posts did well?",
        a: "Yes. Each time it writes a post or proposes post ideas, Publisher is shown two things about your own feed.\n\n· **Your latest 12 posts**, sent, queued or waiting for approval. A new post that says five or more words the way one of them did is written once more in other words. One that is still nearly the same as a recent post isn't saved.\n· **Up to 3 posts that did well**, those on the same Topic first. A post counts when it earned at least twice your usual engagement and at least 5 engagements. It takes 12 posts with results from the last 180 days to say what is usual, and a post is judged from its third day.\n\nIt learns how those posts are written: the opening, the length, how concrete they are. Their figures and claims are not a source, so a new post can't take a number from them.\n\n**Social performance** lists the posts it learns from. Press **Leave it out** (editors and admins) on one that did well for another reason, such as a birthday; **Use it again** puts it back. The post and its results stay as they are.\n\nPosts you write yourself in Compose aren't checked for this.",
        links: [{ label: "See the posts it learns from →", href: "/social/performance#examples" }],
        tags: ["learn", "learns", "best posts", "did well", "performed", "examples", "repeat", "repetitive", "same words", "same sentence", "engagement", "leave it out"],
      },
      {
        q: "How do I see whether my followers are growing?",
        a: "Open **Measure** and press **Followers**: how many followers your connected accounts have between them, how that changed since the start of the period, and a chart of the weeks. **Social performance** lists each account with its own count and change.\n\n· Each network's count is read once a day, for the whole account, so followers you gained outside Publisher count too. The first reading brings back up to a year of counts, where there are any.\n· Growth is the latest count less the one at the start of the period. An account whose counting began part way through says from which day; the people who already followed it are never called growth.\n· Someone who follows two of your accounts is counted in both.\n· A dash means the network hasn't given a count. It is never a zero.\n\nThe **Social distribution** report has a **Followers per account** section, so a client you share it with, or who gets it by email, sees it too. In a report your team has customized, add the section with **Customize**.",
        links: [{ label: "Open Measure →", href: "/measure?show=followers" }, { label: "Each account →", href: "/social/performance#followers" }, { label: "Social distribution report →", href: "/reports/social" }],
        tags: ["followers", "follower growth", "audience", "growth", "subscribers", "count", "gained", "lost", "social performance", "report"],
      },
      {
        q: "What does Insights actually measure?",
        a: "Two different things. Your **pipeline** — what you made, how long it took, what stalled — which the app knows exactly because it owns that data. And **performance** — views, engagement — which it knows only as well as your connected analytics allow. The two are shown separately on purpose.",
        links: [{ label: "Open Insights →", href: "/insights" }],
        tags: ["insights", "metrics", "measurement"],
      },
      {
        q: "Why is a number blank instead of zero?",
        a: "Because a blank means *we do not know* and a zero means *we measured nothing happening*. Conflating them makes missing data look like bad performance. Every dash comes with the reason it is a dash, and every figure carries its sample size and source.",
        tags: ["blank", "zero", "no data", "dash", "missing"],
      },
      {
        q: "Why will the app not recommend anything?",
        a: "Recommendations are deterministic rules, not a model musing over your numbers, and each one refuses to fire below a usable sample. Thin data produces silence rather than confident advice you cannot check. As real content accumulates they start appearing on their own.",
        tags: ["recommendations", "advice", "silent", "rules"],
      },
      {
        q: "What does the engagement figure actually cover?",
        a: "The window means **posts sent in that window**, not engagement earned in it — networks report lifetime totals per post, so engagement earned last week is not a question the data can answer. The evidence line under each figure says so.",
        tags: ["engagement", "window", "lifetime", "social stats"],
      },
      {
        q: "What does the YouTube audit show, and where do its numbers come from?",
        a: "**Measure → YouTube audit** reads your **own** channel through the YouTube Analytics API (the same connection as Settings → Analytics → YouTube; the channel owner or a Brand Account manager signs in once). Pick 7, 28, 90 or 365 days: tiles for views, watch time, retention (how much of a video people watch), net subscribers, engagement and uploads — each against the window before — a daily views chart, then chips that show one part at a time — the first with anything in it — with the evidence under each finding: **what needs work** (new uploads under half the window's median, videos that lose viewers well before the typical point, long gaps in uploading — each with a *fix it →* link that asks the assistant for stronger titles and a thumbnail direction) and **what to keep doing** (the videos carrying the channel, the fastest movers by views per hour, the best holders of attention, the strongest subscriber converters, Shorts vs long-form). **Videos** lists every video with a view in the window, with lifetime views/hour. Figures are cached for a day; **Refresh** pulls them again. YouTube's data lags about two days, so the window ends yesterday. **Ask for a plan** opens the assistant on the same numbers for a 90-day plan. **Impressions, click-through rate and estimated revenue are not on the page**: the first two exist only in YouTube Studio, revenue needs a separate monetary consent the connection doesn't ask for — the page says so rather than showing a blank.",
        links: [{ label: "YouTube audit →", href: "/youtube" }, { label: "Connect YouTube →", href: "/admin/analytics" }],
        tags: ["youtube", "audit", "channel", "analytics", "retention", "subscribers", "shorts", "ctr", "impressions"],
      },
      {
        q: "What does the Site audit check, and how is the health score worked out?",
        a: "**Measure → Site audit** reads your website the way a search engine does: it starts at the address you give (the last one audited, else your WordPress site, else your Search Console property), follows the site's own links and then its XML sitemap, and reads up to 200 pages of that one site, three at a time, obeying robots.txt. An editor or admin presses **Run audit**; it takes a few minutes in the background and the page updates by itself. It checks **the site as a whole** (HTTPS and whether http:// redirects, whether www and non-www lead to one address, robots.txt, the sitemap) and **every page**: its answer (404s, server errors, redirect chains and loops, slow answers), its title and meta description (missing, too long, the same as another page's), H1, canonical, noindex, the phone viewport tag, language, social share tags, structured data that doesn't parse, images without alt text, http:// scripts or images on an https page, links to broken pages on the site and on other sites, hreflang pairs, and sitemap addresses that are broken, redirect, are noindex or that no page links to. Each finding is an **error** (broken for visitors or search engines), a **warning** (costs rankings or clicks) or a **notice** (worth a look, often deliberate); pressed in the list, a finding opens beside it to say why it matters, how to fix it and which pages have it. The page shows one part at a time, picked by the chips under the figures: **What it found**, **Pages**, **The site as a whole**, **Page speed** and **Earlier audits**. The **health score** is the share of the pages checked that have no error — measured, so a site with no page read has no score, not 0. **Page speed** comes from Google PageSpeed Insights for the start page and the four most linked-to pages: a lab score and times on a mid-range phone, and what real Chrome visitors measured over 28 days (LCP, INP, CLS) when Google has enough visits. It needs the platform's Google key (Settings → Keys → YouTube Data API) with the PageSpeed Insights API turned on in its Google Cloud project — the card says so when it isn't. Each audit is compared with the last one of the same site (new findings, counts up or down, what's no longer found); the last 12 are kept, and every table downloads as CSV. Social networks' links aren't checked (they refuse automated checks), and only the first 150 links to other sites are.",
        links: [{ label: "Site audit →", href: "/measure/site-audit" }],
        tags: ["site audit", "technical seo", "broken links", "404", "sitemap", "robots.txt", "canonical", "hreflang", "core web vitals", "page speed", "pagespeed", "health score", "https"],
      },
      {
        q: "Do ChatGPT, Claude or Gemini name my company when a buyer asks?",
        a: "**Measure → AI answers** finds out. Write up to ten questions the way a buyer would ask them who has never heard of you, or press **Suggest questions**, and **Ask now**. Publisher puts each one, word for word, to every assistant your workspace has an AI key for (Google's Gemini, Anthropic's Claude, OpenAI, the maker of ChatGPT), with its own web search on.\n\n· **Named or not**: an answer names you when your company's name, your website's address, or one of **Your products and other names** stands in it.\n· **Who else is named** and **Where the answers come from**: the companies in the answers, and the websites the assistants read. Being written about on those sites is one way to be found.\n· **Make an article idea** turns a question into an article idea, with who was named and what was read. An assistant can only name what it finds.\n\nThe same question can get another answer tomorrow, so watch the trend and not one answer, and the app on somebody's phone also knows where they are and what they asked before. Each answer costs a little on the account behind the key: one or more web searches at 1 to 1.5 cents, and the text. Nothing asks by itself until an admin ticks **Ask them again every week**. When an assistant gave no answer, the page says why, and when nobody answered at all, the answers from the time before stay; pressing **Ask now** again within a few hours asks only what is missing. The last twelve rounds with answers are kept.",
        links: [{ label: "AI answers →", href: "/measure/ai-answers" }, { label: "Settings → Keys →", href: "/admin/api-keys" }],
        tags: ["ai answers", "chatgpt", "gemini", "claude", "ai search", "geo", "generative engine optimization", "aeo", "named", "mentioned", "ai visibility", "competitors", "buyers questions"],
      },
      {
        q: "Insights is empty. Is it broken?",
        a: "Almost certainly not — it needs published content and connected analytics before it has anything to say. Connect Search Console, GA4 or YouTube under Settings → Analytics, and publish a few posts; the panels fill in as the data arrives.",
        links: [{ label: "Settings → Analytics →", href: "/admin/analytics" }],
        tags: ["empty", "no data", "analytics", "setup"],
      },
      {
        q: "Where do recommendations come from — is it AI guessing?",
        a: "No. They come from **deterministic rules** over the measured metrics, not from a language model writing advice. Every recommendation shows the exact figures it was derived from (expand **Evidence**), and inherits the **confidence of its weakest input** — so nothing asserts more certainty than the data supports. Rules also refuse to fire below a minimum sample: a bad-looking rate from two posts produces *silence* rather than a confident warning. If the queue is empty, that means nothing cleared a threshold — which is a real answer, not a failure.",
        links: [{ label: "Insights →", href: "/insights" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["recommendations", "rules", "evidence", "confidence", "ai"],
      },
      {
        q: "Can the system make changes on its own?",
        a: "Only one, and only if you opt in. Applying is gated **twice**: the change must be on an explicit allow-list, **and** the governing function's mode dial must be set to **auto**. Today exactly one change qualifies — raising a Topic's discovery priority — because it's the only genuinely safe lever: it reorders which topics idea-generation is prompted with, deletes nothing, and is undone by resetting the priority under Ideas → Topics. **Publishing and brand identity can't be touched by the engine at all.** Everything else waits in the review queue for you to apply, accept or dismiss. Dismissing silences that finding for two weeks.",
        links: [{ label: "Automation →", href: "/setup/automation" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["auto", "autonomy", "apply", "mode dial", "safety", "allow-list"],
      },
      {
        q: "What is the Insights page measuring?",
        a: "Everything on **Insights** is computed from this workspace's own content — no external connectors needed, so it works from day one. It covers the pipeline (ideas → approved → drafted → published), how long a draft takes to publish, your weekly cadence and whether it's rising or falling, which **Topics** actually reach publication, how many published posts got followed up with social or video, and what's sitting in progress or stalled. Search and traffic figures stay blank until Search Console/GA4 are connected. The page shows one part at a time, picked by the chips under the range; **Recommendations** comes first while any is open.",
        links: [{ label: "Insights →", href: "/insights" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["insights", "metrics", "analytics", "pipeline", "cadence", "topics"],
      },
      {
        q: "Why does Insights show a dash instead of 0?",
        a: "Because they mean different things and conflating them is how dashboards mislead. A **dash means no data** — nothing was measured, and the card tells you why. A **0 means we counted and the answer really is zero**. For that reason counts are always exact, while rates and medians carry a **confidence** based on how many items produced them: “100% publish rate” from two posts is labelled low confidence rather than presented as a fact. Anything built on top of these numbers can therefore cite its basis instead of guessing.",
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["insights", "no data", "confidence", "honesty", "zero"],
      },
      {
        q: "Where do I connect Search Console, GA4 and YouTube?",
        a: "Settings → **Analytics**. **Search Console** and **GA4** use a Google *service account* (no OAuth): paste its JSON — or reuse the platform one shown at the top of the page — then grant that address access in Search Console (Settings → Users and permissions) and GA4 (Admin → Property access management). **YouTube** is different: channel-owned data needs real **OAuth**, so create an OAuth client in Google Cloud Console, paste the ID/secret, add the redirect URI the page shows you, and hit Connect. Every save runs a **live check** against the real API, so a wrong ID or a missing permission is caught immediately rather than showing up later as empty data.",
        links: [{ label: "Settings → Analytics →", href: "/admin/analytics" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["gsc", "search console", "ga4", "analytics", "youtube", "oauth", "connect"],
      },
    ],
  },
  {
    id: "storage",
    label: "Storage & files",
    color: "var(--teal)",
    soft: "var(--teal-soft)",
    entries: [
      {
        q: "Why did my uploaded images disappear?",
        a: "If storage is still set to **local disk**, files live on the server's own disk — and this host wipes that on every redeploy. Images, voiceovers and rendered video all go with it. Switching storage to Google Drive keeps them permanently.",
        links: [{ label: "Settings → Keys → Storage →", href: "/admin/api-keys#storage" }],
        tags: ["files", "missing", "uploads", "disappeared", "redeploy"],
      },
      {
        q: "Connect a Google account, or use a service account?",
        a: "**Connect a Google account** works on any address, including a personal gmail.com one, and files are owned by that account and use its storage. A **service account** is server-to-server with no human sign-in, but it has zero storage of its own and owns everything it uploads — so it only works against a Google Workspace **Shared Drive**. On a personal account the service-account route cannot work at all, however you share the folder.",
        links: [{ label: "Storage settings →", href: "/admin/api-keys#storage" }],
        tags: ["drive", "google", "oauth", "service account", "shared drive"],
      },
      {
        q: "Google says the app is not verified and blocks sign-in.",
        a: "That is the OAuth consent screen still being in **Testing**, which only admits listed testers — not a verification problem. In Google Cloud Console → *OAuth consent screen → Audience*, click **Publish app**. The app only asks for the drive.file scope, which is non-sensitive, so there is no review to pass. Adding yourself as a test user also unblocks it, but Testing status expires the connection after seven days.",
        tags: ["access_denied", "verification", "oauth", "403", "blocked"],
      },
      {
        q: "Are my files public once they are in Drive?",
        a: "No. Nothing is shared by link. The app streams files to signed-in members through its own route, so every view passes through this server and requires a session. With the drive.file scope the app can only ever see files it created itself — it has no access to the rest of that Drive.",
        tags: ["private", "public", "security", "sharing", "permissions"],
      },
      {
        q: "What happens to my files if I disconnect?",
        a: "They stay in Drive and keep working, because the app stores each file's id. Disconnecting only forgets the credential. Deleting the folder in Drive, on the other hand, breaks those links permanently — the app cannot recover from that.",
        tags: ["disconnect", "delete", "files", "recovery"],
      },
    ],
  },
  {
    id: "data",
    label: "Deleting & data",
    color: "var(--rose)",
    soft: "var(--rose-soft)",
    entries: [
      {
        q: "How do I delete something?",
        a: "From wherever it lives — every list and detail surface carries a delete control. Small records confirm inline; anything that takes other data with it asks you to type its name first and lists exactly what else goes, counted from the database rather than guessed at.",
        tags: ["delete", "remove", "cleanup"],
      },
      {
        q: "What happens when I delete a channel?",
        a: "Everything filed under it goes too — scripts, ideas, chats, thumbnails, production projects, voice profiles, assets, wiki docs, research and competitors. The confirmation lists the real counts before you type the name. There is no undo and no export, so read the list.",
        links: [{ label: "Channels admin →", href: "/admin/channels" }],
        tags: ["channel", "delete", "cascade"],
      },
      {
        q: "Why will it not let me remove this admin?",
        a: "Because they are the workspace's last active admin, and removing them would leave nobody able to reach its settings — with no way back from inside the app. Promote someone else to admin first, then remove them.",
        tags: ["admin", "remove", "member", "locked out", "last admin"],
      },
      {
        q: "Revoke or Remove — what is the difference?",
        a: "**Revoke** suspends a membership and keeps the record, so their history stays intact and access can be restored. **Remove** deletes the membership outright. On connected social accounts the same distinction applies: Disconnect marks the account inactive but keeps the record and its post history; Remove deletes it.",
        tags: ["revoke", "remove", "disconnect", "members", "accounts"],
      },
      {
        q: "Is there a record of what was deleted?",
        a: "Yes — every deletion writes an audit entry naming the record *before* it disappears, along with who did it. An audit line holding only an id nobody can look up any more answers none of the questions you have after an accidental delete.",
        tags: ["audit", "log", "history", "accountability"],
      },
    ],
  },
  {
    id: "guide",
    label: "Elsie",
    color: "var(--amber)",
    soft: "var(--amber-soft)",
    entries: [
      {
        q: "What is Elsie?",
        a: "The app's assistant and its guide, under one name. The **Elsie** button in the top bar (Ctrl+/) opens her pane: ask her to do or explain anything — whatever goes out or is hard to undo is proposed first and waits for your yes — and she lists what she'd suggest next. The compass **Tour** button beside it is her guided tour: it flags setup that is genuinely still outstanding, then offers a short tour. She is named for LSI Media: *L-S-I* said aloud is el-ess-eye.",
        tags: ["elsie", "assistant", "ask", "guide", "tour", "onboarding", "help"],
      },
      {
        q: "Where do Elsie's suggestions come from?",
        a: "From the workspace's own numbers, not from a guess: the same decisions the Inbox lists (posts awaiting approval, articles held for review, ideas waiting for a yes or no, a paused queue…) and the open recommendations on Insights. No AI is called to make the list, so it costs nothing as you move around. The ones that belong to the page you are on come first. Each has the page's own button, **Ask Elsie** — which asks her about it like any typed question, so a change still waits for your yes — and an ✕ that stops her suggesting it to you again; *Show them again* at the bottom of the list brings those back. Viewers get questions to ask rather than suggestions, because nothing in the list would be theirs to act on.",
        tags: ["elsie", "suggestions", "recommend", "next", "badge", "dismiss", "hide"],
      },
      {
        q: "What does Elsie know about our customers?",
        a: "Exactly what this workspace has on record, and nothing more — **Brand → What Elsie knows about your customers** shows it line for line. It has three parts: *who they are* (the primary audience and industry from Brand → Company, your audience personas, the active channel's audience profile), *what they responded to* (the best-engaged posts of the last 90 days, results by network and by Topic, the articles and searches that earned clicks) and *what the team approved and rejected* (approval rates, and why ideas were turned down). Every line is marked **Described** (your team's own words), **AI draft** (an audience profile AI wrote, at channel setup or on a refresh, that nobody has edited — unconfirmed) or **Measured** (counted from stored results, with its date). No AI writes any of it, and where something is missing it says **Not known** with a link to where to add it, rather than guessing. The first lines of each part go with every message to her; she reads the rest when a question is about the customer. Comments, messages and reviews are counted but never copied — read them in Social posts → Engage. To make her advice fit better, write the primary audience on Brand and add an audience persona under Ideas → Experts.",
        tags: ["elsie", "customer", "customers", "audience", "persona", "icp", "profile", "responded", "know", "brief"],
      },
      {
        q: "Can Elsie stay open while I work?",
        a: "Yes, on a wide screen. Her pane has a panel button in its header: press it and she sits at the side of the page instead of floating over it, and stays open as you move between pages. Press it again to float her; the ✕ closes her either way, and the Elsie button brings her back where she was. On a narrower window she is always the floating card.",
        tags: ["elsie", "pane", "side", "pin", "dock", "open", "panel"],
      },
      {
        q: "Why does she show me different things than my colleague?",
        a: "Because she is contextual, not a slideshow. Setup steps are filtered against what this workspace has actually done, and steps only the platform operator can act on are hidden from everyone else. A guide that walks you through work you finished last week teaches you to close it.",
        tags: ["elsie", "different", "contextual", "steps"],
      },
      {
        q: "Are there other tours?",
        a: "Yes — the welcome card offers several, each deliberately short: the overview, making content, publishing, measuring, and running the install. Take the one you need rather than sitting through all of them. **Help → Tours Elsie can give** lists the ones with something for you to see; **Take it** starts one from its first step, even one you finished before. Running the install is the platform operator's tour only. While the guided tour is turned off none can start: the list says so, with **Turn the tour on**.",
        tags: ["elsie", "tours", "tracks", "tour", "take it", "start", "again"],
      },
      {
        q: "The badges on the Elsie and Tour buttons — what are the numbers?",
        a: "On **Tour**: how many setup steps are still outstanding for this workspace. It disappears when everything relevant to you is done; steps you dismiss stay dismissed. On **Elsie**: how many suggestions she has for you right now.",
        tags: ["elsie", "badge", "count", "setup"],
      },
      {
        q: "How do I turn the guided tour off?",
        a: "The **Tour** button in the top bar toggles it. Closing the popup with Esc or the X is only *not now* — the tour stays available and will not reopen on you as you navigate. Turning it back **on** clears progress so the tour replays from the start. Elsie's own pane never opens by itself: it is there when you press her button.",
        tags: ["elsie", "off", "disable", "dismiss", "snooze"],
      },
      {
        q: "How do I attach a link or text to a script's chat, and take it off again?",
        a: "Open the script, then **Open in the full chat**. Under **Context**, paste a YouTube link, a page's address or the text itself in the one box and press **Add**: Publisher sees which of the three it is. Several links go in at once, up to 10, and a link you share with a few words around it is opened too. Every reply reads what is attached. Pasted text can be 12,000 characters; for more, save it as a file and use **Upload file**.\n\nThe bin beside an item takes it off, so the replies stop using it. The file behind an upload stays under the channel's Research.\n\nOne message can be 10,000 characters. A longer one isn't sent: the line at the top says so, and your words stay in the box.",
        tags: ["chat", "context", "attach", "paste", "remove", "too long", "script"],
      },
      {
        q: "What can I attach to the assistant or a chat, and how big?",
        a: "The **paperclip** (and **Upload file** in a chat) takes a **PDF, Word (.docx), text, Markdown, CSV, JSON or an image**, up to **2,500 MB**. It's saved as research on the channel and read, so the assistant can use what's in it: it reads a long document a part at a time and says which part. A big file goes up in pieces with a progress bar, and survives a dropped connection; if it does stop, attach the same file again and it carries on from there.\n\nWhat's read has limits, and the file says so when it reaches one (the note is on the channel's **Research** page, with **Read again**):\n· A PDF or Word file is read up to **512 MB**; a larger one is kept and can be opened, but not read.\n· The first **1,000,000 characters** of a document are kept — about 170,000 words.\n· A scanned PDF has no text in it. Gemini can transcribe one up to 18 MB where a Google key is set (it costs a call); otherwise it says so.\n· A PDF with a password can't be read until the password is removed. An old .doc has to be saved as .docx first.\n· An image is described by a vision model (Google or OpenAI key).\n\nVideo and sound can't be attached here, because the assistant can't watch or listen to them. A video for a post goes in **Social posts → Media**. Deleting a file from Research deletes the stored copy too.",
        links: [{ label: "Channels →", href: "/admin/channels" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["attach", "upload", "paperclip", "pdf", "word", "docx", "file size", "research", "assistant", "limit"],
      },
    ],
  },
  {
    id: "appearance",
    label: "Appearance & shortcuts",
    color: "var(--violet)",
    soft: "var(--violet-soft)",
    entries: [
      {
        q: "How do I switch to dark mode?",
        a: "Profile (left rail bottom) → **Appearance** → choose Light, Dark, or Auto (follows your OS). Saves immediately.",
        tags: ["theme", "dark mode", "light mode"],
      },
      {
        q: "What's the LIVE ticker in the header?",
        a: "Real activity from your workspace — autopilot drafts, publishes, queued social variants, render results — scrolling in the top bar. Hover to pause it; click any item to jump to that post. It refreshes every minute and only ever shows events that actually happened. Under reduced-motion it holds still with the newest event visible.",
        tags: ["ticker", "live", "activity", "header"],
      },
      {
        q: "How do I make everything on screen bigger?",
        a: "Profile → Settings → **Content size** — Standard, Large, or Extra large. It scales the whole interface (text, buttons, charts) instantly.",
        tags: ["size", "zoom", "accessibility", "large text"],
      },
      {
        q: "What keyboard shortcuts exist?",
        a: "**Ctrl/⌘+K** — Search pages, content and Help from anywhere.\n**Ctrl/⌘+/** — Open the Ask dock (the assistant) on any page.\n**Ctrl/⌘+Shift+/** — Open the Prompt Library in the assistant or a canvas chat.\n**Esc** — Close any modal (Prompt Library, Improve dialog, the Topic picker).\nOn the **Ideas board**: **j** / **k** move between cards, **x** ticks one, **a** / **r** approve or reject it, **?** lists them.\nOn the Ideas **Review** tab: **a** approves the idea shown, **d** drafts it now, **n** is Not yet, **r** rejects it, **u** undoes the last one, **j** / **k** go to the next and the previous idea.\nIn the **article editor**: **Ctrl/⌘+K** inserts a link (search stays shut while you write), **Ctrl/⌘+Alt+2 / 3 / 4** make a heading and **Ctrl/⌘+Alt+0** a paragraph, **Ctrl/⌘+Shift+7 / 8** a numbered or bulleted list, and Ctrl/⌘+B / I / U as everywhere.\nOn **Help**: **/** puts the cursor in the search.\nForm fields support Tab and Shift+Tab as expected.",
        tags: ["shortcuts", "keyboard"],
      },
    ],
  },
  {
    id: "operating",
    label: "Running the loop",
    color: "var(--green)",
    soft: "var(--green-soft)",
    entries: [
      // "whats-new" has its own category near the top (from the same list), so it isn't repeated here.
      ...APP_GUIDE.filter((t) => t.id !== "whats-new").map((t) => ({ q: t.title, a: t.body, tags: t.keywords })),
      {
        q: "What is the status pill in the header telling me?",
        a: "It answers one question - is the engine working, and what did it last do? - in a sentence: **\"Published an article - 12:02\"**, or **\"Drafted an article\"**, or **\"Nothing has run yet\"**. The coloured dot is the tone of that last event: green done, amber in progress, red something failed.\n\nIf the global pause is on it says **Paused** and nothing else, because that is the only fact that matters until you resume it.\n\n**Click it** for the rest: the last dozen things the engine did, with their full titles, real times and links straight to what it made - plus whether it is running on its own (full autonomy) or waiting for you at the checkpoints you set.\n\n\"Nothing has run yet\" is not a failure. An idle autopilot writes no audit rows on purpose, so a quiet workspace genuinely has nothing to show.\n\nIt replaced a scrolling ticker of all-caps tokens that nobody could read: same information, fewer hieroglyphs.\n\nOn a narrower window the sentence is cut short with … so the header stays on one line — click it for the whole of it.",
        links: [{ label: "Change what runs by itself →", href: "/setup/automation" }],
        tags: ["status", "pill", "header", "ticker", "engine", "activity", "live"],
      },
      {
        q: "Where did Drafts, Publish and Distribute go?",
        a: "They were renamed by format on 19 November 2026, because each served one format in practice — Drafts and Publish were articles, Distribute was social posts, and social drafts weren't under Drafts at all. The rail now reads **Research → Ideas → Articles · Social posts · Video → Measure**: Research and Ideas feed every format, and Measure reads them all.\n\n· **Articles** (was Drafts and Publish) — its overview lists what is being written, what waits at final approval and what went live; its tabs are **All articles** (the board and list), **Audit**, **Website** and **Calendar**.\n· **Social posts** (was Distribute) — the same pages as before; the list of unsent posts is called **Drafts** again.\n· **Video** (was the studio tabs under Drafts) — scripts being written and renders running, with **Scripts**, **Thumbnails**, **Renders** (was Videos) and **Production** as tabs. It shows on the rail only when a YouTube channel exists and the video studio is on.\n\nEvery page kept its address, and old links still work: `/publish` is Articles, `/distribute` is Social posts, and `/drafts` opens Articles. On a phone the bottom tabs read Inbox · Ideas · Articles · Social.",
        links: [{ label: "Articles →", href: "/publish" }, { label: "Social posts →", href: "/distribute" }],
        tags: ["drafts", "publish", "distribute", "renamed", "moved", "missing", "where", "articles", "social posts", "video", "stages", "rail"],
      },
      {
        q: "Where did the Settings, Social posts and Measure tabs go?",
        a: `Nowhere — every page kept its name and its address. **Settings** and **Measure** are grouped: their strips had grown to sixteen and seven tabs in one row, so since 17 November 2026 the first row shows a few **groups** and a second row lists the pages of the group you are in. A note that says "Settings → Keys" still means the page called Keys — it sits under **AI & keys**. **Social posts** was grouped the same way until 5 December 2026 and is one row again: Compose, Queue, Sent, Drafts, Approvals, Calendar, Engage and Media, with **More ▾** at the end of the row holding Captions, Evergreen and RSS.\n\n· ${stageTabsPhrase("/setup")}\n· ${stageTabsPhrase("/distribute")}\n· ${stageTabsPhrase("/measure")}\n\nA name with square brackets is a group and the names inside are its pages; clicking a group opens its first page (**More** is a menu: click it and pick a page). Hover a group to see what is inside it, look at **Every Settings page** at the foot of the Settings overview, or press **Ctrl+K** and type the page's name.\n\nSome names changed so that no two things are called the same: what each Topic earned is **By Topic** (Topics is where Topics are kept, under Ideas). On 19 November the article pages said "article" as the rest of the app does — Blog analytics and Blog report are **Article analytics** and **Article report** — and the stages were named by format (see "Where did Drafts, Publish and Distribute go?"). There is one calendar to look at: **Social posts → Calendar**. Its **Show** switch has three settings — **All** puts posts and articles on one grid (an article sits on the day and hour it went out, in green, or is due, in blue; it can't be dragged there), **Posts** is the posts alone, and **Articles** is the publishing month, where an admin gives an article a date. **Articles → Calendar** opens that same articles' month. An article at final approval with no date has no day to sit on, so the grid says how many there are instead.\n\n**Approvals** — the social posts waiting for an admin — sits in **Social posts**, beside the rest of a post's pages.`,
        links: [{ label: "Settings →", href: "/setup" }, { label: "Social posts → Calendar →", href: "/social/calendar" }],
        tags: ["tabs", "groups", "strip", "moved", "missing", "where", "settings", "social posts", "distribute", "measure", "approvals", "calendar", "drafts", "by topic"],
      },
      {
        q: "What do the badges on the stage strip mean?",
        a: "The strip at the top of every stage page shows the stage, its Overview and its tabs. A **red** badge counts things a person must act on — articles held at review (Articles → All articles), posts awaiting approval (Social posts → Approvals), open audit items (Articles → Audit), replies nobody has opened (Social posts → Engage). A **muted** badge is news — scheduled posts (Social posts → Queue), unsent posts (Social posts → Drafts), discovered ideas (Ideas overview), articles at final approval (the Articles overview), pending invitations (Settings → People & access → People). A badge shows only above zero. A **group** on the first row (People & access, AI & keys…) carries a red badge only — what waits on a person anywhere under it; the muted counts stay on the page's own tab, on the second row. **More** on Social posts counts the same way: only what waits on a person on the pages inside it. Where the Inbox knows more than a count can, the badge deliberately under-counts rather than nag about something that isn't there.",
        tags: ["badge", "count", "strip", "red", "number"],
      },
      {
        q: "How does the Inbox work, and what does each button do?",
        a: "The Inbox has two tabs. **Needs you** is one list of everything waiting on a person, oldest first, with one item open beside it. **How things are** is for reading only: the pipeline, what is coming up, what the engine did, results and shortcuts.\n\nThe open item has ONE main button, and its words follow the item:\n\n**A post waiting for approval** — **Approve**. A post keeps the time it asked for; with none, or one that has passed, it takes the next free posting slot when queue-on-approval is on, and becomes a draft when it is off. **Request changes** sends it back with the note under the post. Admins only.\n**Questions only you can answer** — answer in your own words, only what you'd stand behind if quoted, then **Save the answer and write**. Saved to the Experts profile and asked once; a box left blank is skipped. **Dismiss this question** if it doesn't apply. If a colleague knows the answer, an admin can send them a link: **Someone else knows the answer? Ask them**, under the questions.\n**A claim with no source** — paste a page that supports the sentence and press **Verify the source**, or **Drop the claim** (removes the marker and the record; edit the sentence in the article if it should go).\n**An image that needs your eye** — **Approve the image**, or **Pick or upload instead** in the article.\n**An article held at review** — the item lists the checks it fails and the ones it passes, and carries the article's open questions. The main button is **Save the answer and write** while a question is open, **Move to final approval** once every required check passes, and **Open the article** otherwise. An admin also has **Override and move it on**: a second button that takes a deliberate click and records the name and the reason. It moves the article on, but an article with a [NEEDS SOURCE] marker in its text still isn't published until that claim has a source or is dropped, and the item says so.\n**A finished article for your website** — when Publisher can't put it there itself: **Download the article**, add it to your site, paste its address under **Where it went live** and press **Mark as published**. Someone else runs the site? **Send it to them** makes a link for that person, and once they say where it is live the main button becomes **Mark as published**. Admins only.\n**An invitation not yet accepted** — **Send it again**, or copy the join link and hand it over yourself. Admins only.\n\n**Not now** sets the item aside for a day, 3 days or a week: out of your Inbox and its count until then, and only yours. **Set aside** under the chips lists what you set aside, each with **Bring it back**. **Assign to me** shows everyone you have taken it.\n\nThe chips narrow the list to one kind. The number on the **Needs you** tab is what waits on you, and an article counts once however many questions it carries. A long list holds the first of each kind, and the line under it says how many more are behind; the number counts those too. On a long item the row of buttons stays at the top as you scroll, except on a phone. What someone with a higher role decides is listed under its own heading, to read. **Why it is waiting**, beside the item, says the rule that holds it and what happens if it is left. Connections, posting slots and analytics that need care are under **Also needs attention**.\n\nKeys, when you are not typing: **A** presses the main button (on a post, on questions someone else answered, and on an article someone says is live, it asks first: the button says *Press A again*, and a second **A** within a few seconds does it; any other key cancels, and a click on the button does it at once), **N** opens Not now, **J** and **K** go to the next and the previous item, **U** brings back what you just set aside. The override and Send it again have no key.",
        tags: ["inbox", "queue", "cards", "approve", "answer", "verify", "drop", "held", "not now", "set aside", "snooze", "keys", "shortcut", "override", "how things are"],
      },
      {
        q: "Can I see what waits on me in all my workspaces at once?",
        a: "Yes, if you belong to more than one. Open the **Inbox** and press **All workspaces**, or press the red **N elsewhere** beside the workspace's name at the top.\n\nEach workspace with something for you shows its number and its five oldest things, with how long each has waited (for an article, when it last changed). The workspace with the oldest thing is at the top. Workspaces with nothing for you are named at the foot.\n\n· **Press a line** and Publisher switches to that workspace and opens it in its Inbox, where you decide it. Nothing is decided on the list itself.\n· **Open its Inbox** or **See all** switches without picking one thing.\n· To come back, press **All workspaces** again.\n\nThe list follows your role in each workspace: where you are an editor, posts that wait for an admin aren't in it. What you set aside with **Not now** isn't either. A workspace that is on hold, or that asks for two-factor sign-in you haven't set up, is named with the reason instead of its list.",
        links: [{ label: "All workspaces →", href: "/inbox?view=all" }],
        tags: ["all workspaces", "elsewhere", "other workspaces", "inbox", "companies", "switch", "waiting", "needs you", "overview", "one list"],
      },
      {
        q: "Does the AI make up figures in articles?",
        a: "It can, so every new draft is checked before it is kept. The writer is told never to invent a figure, a study, a quotation or a client story. Publisher then reads the draft and finds every sentence that states one nobody gave it.\n\n· **What a published page could back**, such as a public rate or a law, gets a **[NEEDS SOURCE]** marker. The article can't be published until the claim has a source or is taken out.\n· **What only you could know**, such as a client's result or your own data, is **taken out** of the draft if you never told Publisher about it.\n· **Advice and examples**, such as \"set aside 10%\", are left alone.\n\nWhat was taken out is listed on the article, in **Review**, beside **Citations**. If one of those statements is true and you can show it, write it back in with its source. The draft exactly as the AI wrote it is under **Versions**.\n\n**To keep a figure of your own in articles**, put it on **Brand**, under Company or What makes us different, or in an expert's profile. The writer is given those, so the figure isn't treated as made up.\n\n**Social posts the engine writes** are checked too. One that states something nobody gave the writer is rewritten once without it. If it still does, it isn't saved, and the idea stays on the board. A figure in an idea **you** wrote counts as given, and so does what the shared article says.\n\nThe article check runs on new drafts and redrafts. It doesn't change articles you already have, and it can miss one: still read the article before it goes out.",
        links: [{ label: "Brand →", href: "/brand" }],
        tags: ["invent", "made up", "hallucination", "statistic", "figure", "fake", "study", "source", "claim", "draft", "post", "truth", "accurate"],
      },
      {
        q: "Can Publisher describe our company from our website?",
        a: "Yes. Open **Brand → Company**, type your address in **Your website** and press **Draft from your website**. You don't have to save first.\n\nPublisher reads the home page and a few pages that say what you do, never blog posts, and suggests a short description. It says how many pages it read. If the suggestion states something your pages don't, that sentence is named so you can check it.\n\n**Nothing is filled in by itself.** Press **Use it**, change what you like, then **Save changes**. It uses a little AI credit each time. Publisher only reads your site and changes nothing there.\n\nAn admin sets the address. An editor can press the button once Publisher knows it. The same address is used to find your figures, to look for an article you put on the site by hand, and on post pictures with a frame.",
        links: [{ label: "Brand → Company →", href: "/brand#company" }],
        tags: ["website", "address", "url", "description", "describe", "company", "brand", "start", "setup", "new", "read", "site", "about"],
      },
      {
        q: "How do I give the writer our true figures?",
        a: "Let your website supply them. An admin opens **Brand → What makes us different** and presses **Find figures on our website**. Publisher reads up to 12 of your site's own pages (products, about, customers; never blog posts) and lists the figures they state that Brand doesn't have yet, in the page's exact words, each with a link to its page.\n\n1. Read each one. **Add** only what is still true.\n2. Added figures join the list above. Edit them there if you like.\n3. Press **Save changes**. Until then nothing is kept.\n\nFrom then on the writer is told them, and a new draft that uses one keeps it. No AI is used, so it costs no AI credit. It leaves out exact numbers on pictures of a product's screens, because those are usually sample data, so check the list isn't missing one you need and type that in yourself.\n\nPublisher has to know your website: the address in **Brand → Company → Your website**, or else the one connected under **Settings → Connections**.",
        links: [{ label: "What makes us different →", href: "/brand#different" }],
        tags: ["figure", "numbers", "statistics", "facts", "brand", "website", "proof", "true", "own", "company", "find", "clients"],
      },
      {
        q: "Why does an idea say it states something with no source?",
        a: "Because its title, or its reason for working, states a figure, a study, a quotation or a customer's result, and Publisher can't find where that came from. It looks on **Brand**, in your experts' answers, in the idea's Topic, in the titles of the sources listed on the idea, and for a video in the channel's description and memory. It matters because an idea's title becomes the headline, the video's title or the post's first line.\n\nThe board shows these ideas under the **No source** chip, and **Review** marks them in the list. Open one and an editor picks:\n\n- **Say it without this**: the AI rewrites the title without the figure (one short call). In the reason, that sentence is simply taken out. For an article or a post, the old title stays in the idea's history.\n- **It's fine**: it's true and may be said, or it's an example. It isn't pointed out again, and the article, script or post written from the idea may say it too.\n- **Change the words yourself**: type a new title or reason and press Save.\n\nIt's a pointer only. You can still approve the idea, and nothing is hidden, rejected or changed without you. Ideas a person typed or imported aren't marked; ideas added through Elsie or a connected AI app are, because an AI worded them. A true figure about your own company belongs on **Brand → What makes us different**: once it is there, no idea is marked for it. Marking uses no AI, and it can name a harmless title or miss a claim without a figure.",
        links: [{ label: "Ideas with no source", href: "/ideas?bare=1" }, { label: "Open Brand", href: "/brand#different" }],
        tags: ["idea", "ideas", "figure", "number", "source", "made up", "claim", "title", "headline", "review", "statistic"],
      },
      {
        q: "Why does an article's description in Google stop mid-sentence?",
        a: "Google shows about 155 characters under an article's title, and until 31 December 2026 Publisher cut a longer text there, often in the middle of a word. New descriptions are written to fit: one that comes back too long is asked for once more, then keeps only its whole sentences.\n\n**Articles** lists the older ones under **Search descriptions that break off**, and each article shows it under **Search**. An editor picks one:\n\n- **Keep the whole sentences** takes out the words shown struck out. No AI is used. With several, one button does it for all of them, except articles live on WordPress.\n- **Write a new one** asks the AI for a new description from the article's text.\n\nOr type your own under **Search** and press Save. If yours is a long phrase without a full stop, add one and it leaves the list.\n\nAn article at final approval goes back to review, as after any edit. A page somebody put on your site by hand changes only when they change it there. Google can take days to show a new text, and sometimes shows other words from the page.",
        links: [{ label: "Articles →", href: "/publish" }],
        tags: ["meta", "description", "google", "search", "snippet", "cut", "cut off", "truncated", "breaks off", "seo", "155"],
      },
      {
        q: "Which of our articles state a figure with no source?",
        a: "**Articles** lists them, under **Statements with no source**: articles in review, at final approval or published that state a figure, a study, a quotation or a client story with nothing to show for it. That means no link to another site's page in the same paragraph, and nothing on **Brand** or in an expert's answers that says it. New drafts are checked as they are written; this finds what older and hand-written articles say.\n\nThe title and the search and share texts are read too. One is listed when it states something the article's own text doesn't say, with the name of the place in front of it. Change it there, or give it a source. A new draft whose title does this gets a claim under **Citations** straight away.\n\nPress **Look at them** on an article. For each statement, an editor picks one:\n\n- **It needs a source** lists it under **Citations**. There you can press **Find a source**, paste a link, or press **Nobody can back this up** to take it out.\n- **It's fine** is for an example or common knowledge. It isn't listed again.\n\nNeither changes the article's text. When you add a source, the sentence gets a link to it. On a published article that changes Publisher's copy: press **Update on WordPress…** on the article, or replace the page yourself, to show it on your site.\n\nIf the article isn't published yet, a statement that needs a source holds it until you deal with it. Posts, post ideas and the email made from an article leave out what is on this list, until it has a source or somebody says it's fine.\n\nA figure about your own company belongs on **Brand → What makes us different**: once it is there, it leaves the list of every article.\n\nNo AI is used. The list can name a harmless sentence, or miss a claim that has no figure in it, so it doesn't replace reading the article. Only articles in Publisher are read, not posts you wrote straight on your website.",
        links: [{ label: "Articles →", href: "/publish" }],
        tags: ["figure", "statistic", "source", "claim", "older", "old", "published", "check", "unsourced", "citation", "study", "true"],
      },
      {
        q: "What if nobody can back up what an article says?",
        a: "Take it out. A draft can state a figure or a client story that nobody at your company can support, and then a question asks you for the source. Under that question, or under a claim with no source, an editor presses **Nobody can back this up**.\n\nPublisher reads the article and finds every place that rests on it: the text, headings, the title and the search description. It shows each one with the words that would go **struck out**, and how it would read without them. **Nothing changes yet.** If that is right, press **Take it out of the article**. The question or the claim closes, and the text as it was stays under **Versions**.\n\nIn the text it only takes words away. A change that adds a figure or a link, or rewrites the sentence, isn't offered. Where that isn't enough, as in a heading or a title that is only the claim, you get a box with **new words** to start from. Change them, or empty the box to leave that place as it is: only what stands in the box goes in when you press. If someone changed the article in the meantime, nothing is taken out and it asks you to look again.\n\n**Dismiss this question** and **Drop the claim** are different: they close the item and **leave the sentence for readers**. Use them when the sentence is true, or doesn't need a source.\n\nTwo things it doesn't touch: posts and emails already written from the article, and the page on your site if the article is live. Update those yourself. Each look uses a little AI credit.\n\nDoes the article have several open questions nobody can answer? You don't need to go one by one: see **Can I close all of an article's open questions at once?**",
        links: [{ label: "Questions in the Inbox →", href: "/inbox?only=questions" }],
        tags: ["claim", "source", "statistic", "figure", "invented", "made up", "take out", "remove", "unsupported", "question", "dismiss", "drop"],
      },
      {
        q: "Can I close all of an article's open questions at once?",
        a: "Yes, when nobody has the answers. Above the questions, in the **Inbox** and on the article under **Improve it**, an editor presses **Show the article without them**. Publisher reads the article once, for all the open questions together, and shows:\n\n- every place that rests on one of them, with the words that would go **struck out**, and which question it belongs to\n- headings and titles that are only the claim, each with a box of **new words** to start from\n- the questions that only ask for **something more**, such as an example or a file format. The article says nothing that needs them, so they can close\n\n**Nothing changes yet.** Untick what should stay, then press **Take it out and close the questions**. A question closes only when everything that rests on it is out, so one with an unticked place stays open. The text as it was stays under **Versions**.\n\nA question with words waiting to be checked, from a colleague or from your own pages, is left out of it: that one may have its answer.\n\nDo you know some of the answers? Save those first, then do this for the rest. Each look uses a little AI credit.",
        links: [{ label: "Questions in the Inbox →", href: "/inbox?only=questions" }],
        tags: ["questions", "all", "at once", "together", "close", "nobody knows", "no answer", "without answers", "finish", "article", "ready"],
      },
      {
        q: "Can Publisher find a published answer to an article's question?",
        a: "Yes, for questions that ask for something public: a study, a law or a rule, or where a figure comes from. When an article has such a question, **Look on the web** stands under its questions, in the **Inbox** and in **Improve it** on the article.\n\nPress it, and Publisher searches the web for up to three of those questions, reads the pages, and looks for one that gives the answer itself. What it finds is copied into the question's box word for word, with a link to the page and a line on whose page it is. **Open the page and check it**, change the words if you like, then save. Nothing is saved until you do.\n\n· **The source goes along.** The passage written from it says whose finding or rule it is and links to that page.\n· **It isn't kept as your own knowledge.** Your answers go to the Experts profile, where later articles read them. What a public page says stays with this article.\n· **Finding nothing is an answer too.** When no page gives it, the line under the button says so. A page that only comes close isn't offered.\n\nYour own website, forums and social posts are never used as a source. What your team saw or did isn't on the web, so those questions still need a person. Each press uses a few searches and a little AI credit.",
        links: [{ label: "Questions in the Inbox →", href: "/inbox?only=questions" }],
        tags: ["question", "answer", "web", "study", "regulation", "law", "source", "published", "statistic", "cite", "look", "find"],
      },
      {
        q: "Can Publisher answer an article's questions from our own website?",
        a: "It can look. Under the questions, in the **Inbox** or in **Improve it** on the article, an editor presses **Look in our pages and documents**. In a minute or two, Publisher reads up to twelve pages of your website (the ones that say what you do, and posts close to the questions), your products and the closest documents on **Brand** that the writing may use, and what your experts answered before.\n\nWhere it finds words that answer a question, it copies them into the box exactly as they are written, with the page, document or person they came from. **Check that they answer the question and are still true**, change what you like, then save. Nothing is saved, and nothing goes into the article, until you do.\n\nA line under the button says what was read and how many questions it found words for. Finding nothing is common for questions about what someone saw or did: only a person can answer those. A box with an answer already waiting is left alone, and so is what you are typing.\n\nIt doesn't read articles that Publisher published, because they can't prove themselves. If it says it doesn't know your website, connect the site under **Settings → Connections**, or add a document under **Brand**. Each look uses a little AI credit.",
        links: [{ label: "Questions in the Inbox →", href: "/inbox?only=questions" }, { label: "Documents on Brand →", href: "/brand" }],
        tags: ["question", "answer", "website", "document", "look", "find", "expert", "own pages", "knowledge"],
      },
      {
        q: "Can someone without an account answer an article's questions?",
        a: "Yes. An admin opens the article's questions in the **Inbox** (or under **Improve it** on the article) and unfolds **Someone else knows the answer? Ask them**. Write the person's name, choose how long the link stays open and press **Make a link**.\n\nPublisher doesn't send it: press **Copy the message** (change it first if you like) and paste it into your own email or chat. The person sees the article's title and the questions that were open when you made the link, not the article, and types their answers on a phone or computer, or adds a recording of them. They can leave a question blank, and can send once.\n\nThe answers come back into the boxes with the person's name over them, and the admin who made the link gets a notice. **Nothing goes into the article by itself**: read them, change what you like, then press **Save the answers and write**. Words you didn't change are kept in the Experts profile under that person's name. If a second person answers the same question, the first answer stays above the box. An answer that comes after a question was closed shows on its card under **Improve it**.\n\n**Several articles for the same person?** Tick them under **Ask about these articles too, in the same link** before you press **Make a link**. The person gets one message with one link, sees the articles as a list, and sends their answers for each one separately, now or later. **Take this article out of the link** leaves the others open, **Turn off the whole link** ends them all.\n\nMaking another link for the same article, or **Turn off the link**, ends the one before.\n\nIf somebody else answered or dismissed the question while you were typing, your answer is kept in the Experts profile and the line at the top says so.",
        links: [{ label: "Questions in the Inbox →", href: "/inbox?only=questions" }],
        tags: ["question", "expert", "colleague", "link", "answer", "no account", "outside", "client", "phone"],
      },
      {
        q: "Can we answer an article's questions by speaking?",
        a: "Yes. Record yourself answering them, in one go and in any order, for example with your phone's voice memos. Then press **Add a recording** above the questions, in the **Inbox** or under **Improve it** on the article. Publisher writes down what you said and puts each sentence in the box of the question it answers.\n\n· **Nothing is saved by it.** Read the boxes over, names and figures first, change what you like, then save as usual. AI writes the words down and can mishear; a word it couldn't make out is marked [unclear].\n· **The words are yours.** The AI only decides which sentence goes with which question.\n· **Words already in a box stay.** What you said is added under them.\n· **What fits no question isn't lost:** it stands under **Also said, but in no box**.\n· **A colleague can do the same** on the page your link opens, without an account. They press **Send your answers** when the boxes are right.\n· **Up to 30 minutes and 100 MB.** Its sound goes to Google to be written down, on your workspace's Google key, and the recording isn't kept. If it can't be sent, press **Try again** or **Save the recording**.",
        links: [{ label: "Questions waiting →", href: "/inbox?only=questions" }],
        tags: ["speak", "say", "voice", "voice memo", "recording", "record", "microphone", "dictate", "answer", "question", "expert", "colleague", "phone", "aloud"],
      },
      {
        q: "Someone else runs our website. How do I send them a finished article?",
        a: "Make them a link. When an article is finished and Publisher can't put it on your site itself, it is in the **Inbox** under **For your website**. An admin opens it and unfolds **Someone else runs the website? Send it to them**, writes the person's name, chooses how long the link stays open and presses **Make a link**. The same is in the article's **Going out** group.\n\nPublisher doesn't send it: press **Copy the message** (change it first if you like) and paste it into your own email or chat. The person needs no account. Their page has everything the website needs:\n\n· the article to copy, with its headings, links and lists, or as HTML code, or as a file\n· the title, the last part of the address, and the title and description for Google, each with **Copy**\n· the main picture to download, with its description, and any pictures inside the text\n· the day it should go up, if you set one\n· how it should look\n\nWhen it's live they paste the page's address at the bottom. You get a notice, and the article is back in your Inbox with that address. **Nothing is marked by itself**: open the page, check it, then press **Mark as published**. If the article changed after they copied it, their page asks them to copy it again, and the Inbox tells you. A preview or editor address is refused, since visitors can't open it.\n\n**Several finished articles?** Tick them under **Send these finished articles too, in the same link**: one message, one link, and the person puts them up one after the other. An article that still has open questions says so, so you can hold it back. **Take this article out of the link** leaves the others open, **Turn off the whole link** ends them all.\n\nMaking another link for the same article, or **Turn off the link**, ends the one before. The page shows the article only while it is finished: if you take it back to review, it says to wait.",
        links: [{ label: "Finished articles in the Inbox →", href: "/inbox?only=website" }],
        tags: ["website", "webmaster", "web person", "agency", "link", "no account", "wordpress", "publish", "send", "live", "copy", "paste"],
      },
      {
        q: "No website is connected. What does an article's day do?",
        a: "It reminds you. Publisher can't put the article on your site itself, so a person does it that day.\n\n· **Set it** in the article's **Going out** group, or by dragging it onto a day in **Articles → Calendar** (admins).\n· **When the day comes**, admins get a notice. It says who has the article's link, or that nobody has it yet, or what still holds it. The **Inbox** says \"due today\" on the article.\n· **The link** you make for whoever runs the site says \"not before\" that day, and Publisher suggests keeping it open for at least a week after it.\n\nIf you change the article's text, it goes back through review and its day comes off: setting a day is the approval to go out. Once it is approved again, **Going out** has **Set that day again**.",
        links: [{ label: "The publishing calendar →", href: "/blog/calendar" }],
        tags: ["day", "date", "schedule", "due", "by hand", "no wordpress", "website", "reminder", "notice", "calendar"],
      },
      {
        q: "I put an article on our website by hand. Does Publisher notice?",
        a: "Yes. While a finished article waits under **For your website** in the **Inbox**, Publisher looks for it on your own website every few hours. Press **Look on our website** on the article to have it look at once.\n\nIt opens the pages whose name is like the article's and compares the text, sentence by sentence. When most of the article is there, the address is filled in under **Where it went live**, and admins get a notice. If a sentence is missing or worded differently there, it says so and shows the first one.\n\n**Nothing is marked by itself**: open the page, check it, then press **Mark as published**. For a new version of a page that was already live, it says so only once all of the new text is there and what you took out is gone; until then it names what still stands there.\n\nPublisher looks on the website it knows: the address under **Brand → Company → Your website**, or else the connected one. It doesn't find a page with quite another name, or one behind a sign-in: paste that address yourself. It only reads your site and changes nothing there.",
        links: [{ label: "Finished articles in the Inbox →", href: "/inbox?only=website" }],
        tags: ["website", "live", "found", "address", "url", "by hand", "mark as published", "look", "no wordpress"],
      },
      {
        q: "What do the statuses mean?",
        a: "**Articles**: drafting → draft_review (auto-review runs here) → final_approval (waits for the publish day or an admin's Publish) → published.\n**Article ideas**: discovered → approved → drafted (or rejected / merged). Only approved ideas are drafted.\n**Video ideas**: new (Discovered) · approved (Approved) · in_progress / scripted (Drafted) · archived (Rejected).\n**Images**: pending → approved; roles featured and og.\n**Citations**: verified or not, each tied to a [NEEDS SOURCE] marker.\n**Social posts**: draft → scheduled → posted / partial / failed, with approval pending / approved / changes requested when the approval workflow is on; one post fans out to one target per network, each with its own status.\n**Function modes**: manual (AI acts only on clicks) · assisted (AI runs, queues at a human checkpoint) · auto (unattended).",
        tags: ["status", "statuses", "draft_review", "final_approval", "discovered", "approved", "pending"],
      },
      {
        q: "What is the video studio switch?",
        a: "The **Video** stage — Scripts, Thumbnails, Renders and Production, the scripting studio — shows on the rail only when a YouTube channel exists and the **Video studio** row on Settings says **Shown** (an admin changes it there with **Change**). Turning it off hides Video and the video-idea controls on the Ideas board; nothing is deleted, existing video cards stay, and direct links still work. Packaging an article into a short or an AI video render is not the studio and is never gated.",
        tags: ["studio", "scripts", "thumbnails", "videos", "production", "hide", "youtube channel"],
      },
      {
        q: "There's no WordPress connection — how do I get an article onto my site?",
        a: "On the **Articles** overview every article at final approval has **Download HTML** (and **Articles → Website → Download as HTML** lists every approved or published one): a self-contained file with the meta title, description, canonical and Open Graph tags, a little CSS, and the article with its images embedded (the app's own image links need a session, so embedding keeps the file standing on its own). Add `?fragment=1` to the link for just the article body, for pasting into a CMS block. Once it's on your site, **Mark as published** with the live URL records it as published so social variants, analytics and the board move on. The same article waits in the **Inbox** under **For your website**, and if someone else runs the site you can send them a link there with everything they need. For social previews, upload the Open Graph image to your site and point og:image at its public URL — crawlers ignore embedded images.",
        links: [{ label: "Articles →", href: "/publish" }],
        tags: ["html", "export", "download", "wordpress", "manual", "mark as published"],
      },
      {
        q: "An article is published but has no live link — how do I add it?",
        a: "Articles marked published before the live link was required have no web address in Publisher, so Add link in the composer can't offer them and analytics can't match their page. An admin pastes the page's full address (https://…) into **Add live link** in the article's **Going out** group, on its row under **Published** on the Articles overview, or under **Published without a live link** for older ones. It's saved only for a published article that has no link yet. A saved link is never replaced from here. The site's home page, or an address another article already has, is refused. The date it went live stays as it was.",
        links: [{ label: "Articles →", href: "/publish" }],
        tags: ["live link", "url", "web address", "published", "add live link", "analytics", "add link"],
      },
      {
        q: "Where did Blog → Automation, Social → Settings, the Social overview and Blog → Ideas go?",
        a: "Into the stages. Blog → Automation is **Settings → Automation**; Social → Settings is **Settings → Schedule** (its auto-dials are under Automation, and require-approval under People); the Social overview is **Social posts**; Blog → Ideas and a channel's Ideas are the one **Ideas** board; Home is the **Inbox**. Every old link redirects to the new place, and every module page (Posts, Board, Calendar, Engage, Intel…) kept its URL as a tab inside its stage.",
        tags: ["moved", "where is", "old", "automation", "social settings", "blog ideas", "home", "dashboard"],
      },
      {
        q: "Can the app generate posts and articles on a schedule, by itself?",
        a: "Yes — two dials, one autopilot.\n\n**Articles**: the autopilot (sweeps every 30 min) discovers ideas, drafts approved ones, and can publish gated posts, governed by the per-function mode dials under **Settings → Automation**. Set **Weekly article target** there to cap how many it drafts per rolling 7 days.\n\n**Social posts**: turn on **Auto-generate posts** under Settings → Automation and set a number per week. A social post now starts as an **idea**: the autopilot proposes post ideas per Topic (and one per angle of each newly published article), they take the **social idea gate** — *approve themselves* (the default, so the feed keeps running) or *wait for a person* — and one approved idea per sweep becomes a post in your motif tone, with an auto-image, queued into a free posting slot or **held for approval** when the approval workflow is on. Ideas you add yourself always wait for you. Every post carries its Topic and links back to its idea.\n\nSafety rails: everything respects the global pause, counts against the daily AI budget (20 unattended generations per workspace per day — your own Generate doesn't count, and when it's spent only generating stops; publishing and queueing carry on), and **placeholder output is never stored** — if no real AI key resolves, nothing is generated rather than something fake. The Social mode dial (Settings → Automation) must be assisted or auto for post generation to run.",
        links: [{ label: "Settings → Automation →", href: "/setup/automation" }, { label: "Settings → Schedule →", href: "/setup/schedule" }],
        movedFrom: ["videos"], // under Videos until 2026-12-08; its old link still opens it
        tags: ["autopilot", "autonomous", "generate", "schedule", "articles", "posts", "weekly"],
      },
    ],
  },
];

export type Theme = "light" | "dark" | "auto";
