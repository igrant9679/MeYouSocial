import { PRODUCT } from "@/lib/product";
import { ARTICLE_STATUSES, LIST_DEFAULT, LIST_MAX } from "@/lib/articles-api";
import { EVENT_LABEL, HOOK_EVENTS } from "@/lib/outgoing/events";

/**
 * What GET /api/v1 lists (E-SEC-16; brought up to date 2026-12-26, roadmap step 5). Every address under /api/v1 is
 * here with each method it answers, or `npm run eval:api` fails (it runs before every build).
 */

export type Endpoint = { method: "GET" | "POST"; path: string; scope: "read" | "write" | "signed in"; description: string; query?: Record<string, string>; body?: Record<string, string> };

export const ENDPOINTS: Endpoint[] = [
  {
    method: "GET", path: "/api/v1/articles", scope: "read", description: "The workspace's articles, newest first, without their text.",
    query: { status: ARTICLE_STATUSES.join(" | "), q: "words in the title", limit: `1 to ${LIST_MAX} (${LIST_DEFAULT} if left out)`, after: "the `next` of the page before", ideaId: "instead of a list: where the draft of one idea stands (writing, ready, failed, waiting, rejected), and its article once it is ready" },
  },
  { method: "GET", path: "/api/v1/articles/[id]", scope: "read", description: "One article: its text as HTML, its search and sharing fields, its public address once live, and what still holds it back (heldBy)." },
  {
    method: "POST", path: "/api/v1/articles", scope: "write",
    description: "Have Publisher write an article from a title, or from an article idea on the board. It answers 202 at once and writes for a minute or more: ask the address in `check` until it is ready. The article then waits at review for a person; nothing here publishes. The same title again answers with the same article. Refused (409) while the workspace is paused or on full autonomy.",
    body: { title: "a new article's title (or send ideaId)", ideaId: "an article idea on the board", keyword: "optional focus keyword", audience: "optional: who it is for", angle: "optional: what makes it worth writing" },
  },
  { method: "GET", path: "/api/v1/channels", scope: "read", description: "The workspace's channels." },
  { method: "GET", path: "/api/v1/ideas", scope: "read", description: "Video ideas, newest first, up to 100.", query: { channelId: "only this channel's" } },
  { method: "GET", path: "/api/v1/scripts", scope: "read", description: "Video scripts, last changed first, up to 100.", query: { channelId: "only this channel's" } },
  { method: "POST", path: "/api/v1/scripts", scope: "write", description: "Start an empty script on a channel.", body: { channelId: "the channel", title: "the script's title", workflow: "optional: canvas (default) or builder" } },
  { method: "GET", path: "/api/v1/social-posts", scope: "write", description: "For Producer Studio: the workspace's name, and how many connected accounts a post sent here would go to." },
  {
    method: "POST", path: "/api/v1/social-posts", scope: "write",
    description: "From Producer Studio: a finished video, or pictures in each network's own size. Publisher fetches the files from Producer's address and makes a post that waits for a person's approval. The same externalId again answers with the post already made.",
    body: { externalId: "producer:…", title: "the post's name", text: "the post", captions: "optional: a text for each network", videoUrl: "the video, or:", pictures: "sizes, each with its pictures' addresses", kind: "with pictures: what they are" },
  },
  { method: "GET", path: "/api/v1/social-posts/results", scope: "read", description: "How posts sent from Producer Studio did: where each stands and, per account, its newest numbers and those of its first week. An id with no post here is left out.", query: { ids: "producer:<id>,… (up to 100)" } },
  { method: "GET", path: "/api/v1/social-posts/queue", scope: "read", description: "Social posts scheduled in the days ahead, and those waiting for approval.", query: { days: "how far ahead to look" } },
  { method: "GET", path: "/api/scripts/[id]/export", scope: "signed in", description: "A script as a file.", query: { format: "docx | pdf" } },
  { method: "GET", path: "/api/scripts/[id]/generate", scope: "signed in", description: "Write a script, streamed as server-sent events.", query: { stage: "outline | script" } },
];

export const CATALOG = {
  name: `${PRODUCT} API`,
  version: "1.1",
  authentication: "Authorization: Bearer <workspace API token from Settings → API tokens>, read-only or read-and-write as each address's `scope` says; or the session cookie from a browser. `signed in` addresses take the session only. A workspace on hold answers 423 and says why. An error answers {\"error\": \"…\"} in words.",
  endpoints: ENDPOINTS,
  notices: {
    where: "Settings → Other tools",
    note: "Publisher can also call you: a signed POST to an https address of yours when an article or a social post goes out or fails.",
    events: Object.fromEntries(HOOK_EVENTS.map((e) => [e, EVENT_LABEL[e]])),
    body: "{ id, type, at, workspace: { id, name }, data }. `data` holds `article` (with `updated`, or `reason` when it failed) or `post` (with each account's result). A test has the type `test`.",
    signature: "X-MeYouSocial-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of \"<t>.<raw body>\" with the address's signing secret>. Check it, and refuse a t more than five minutes from your clock.",
    delivery: "Answer any 2xx within 10 seconds. Anything else is tried again, six times over about two hours; `id` stays the same, so you can drop a repeat. Answer 410 to stop them for good.",
  },
  mcp: {
    path: "/api/mcp",
    note: "For AI apps: an MCP server over HTTP. Sign in (OAuth) or send the same token. Read looks things up; write also adds ideas and drafts, which wait for a person.",
  },
};
