import { requireRole } from "@/lib/acl";
import { parseQuestions } from "@/lib/ask-expert";
import { askedPage, openQuestionsOf } from "@/lib/ask-expert-data";
import { aiStop } from "@/lib/press-says";
import { hit } from "@/lib/rate-limit";
import { noEars } from "@/lib/recording";
import { recordingSays, takeRecording } from "@/lib/recording-in";
import { NOT_NOW, SAID_MAX, type SaidAsk } from "@/lib/said-answers";
import { sayAnswers } from "@/lib/said-answers-run";

export const dynamic = "force-dynamic";
export const maxDuration = 900;

const tooBig = (name: string) => `${name} is over 100 MB. Save only its sound (MP3 or M4A), or record your answers in two parts.`;
const asksOf = (rows: { id: string; questions: string }[]): SaidAsk[] => rows.flatMap((f) => parseQuestions(f.questions).map((q, n) => ({ key: `${f.id}:${n}`, q: q.q })));

/**
 * Answers said aloud (lib/said-answers.ts), from an editor (`postId`) or from the colleague who was sent the questions (the link's own token,
 * in a header: an address is logged). ⚠ Without an account the signed link is the permission, for the questions it asks and only while it is
 * open; each listening costs the workspace, so a link has its own limit.
 */
export async function POST(req: Request) {
  const token = (req.headers.get("x-answer-link") ?? "").slice(0, 200);
  if (token) {
    const page = await askedPage(token);
    if (!page?.findings.length) return recordingSays("This link doesn't open any more, so this can't be listened to. Ask whoever sent it for a new one.");
    const workspaceId = page.share.workspaceId, asks = page.findings.flatMap((f) => f.asks.map((q, n) => ({ key: `${f.id}:${n}`, q: q.q })));
    return takeRecording(req, {
      whose: `link:${page.share.id}`, max: SAID_MAX, tooBig,
      stop: async () => (await aiStop(workspaceId) ?? await noEars(workspaceId)) ? NOT_NOW
        : (await hit("recordingsPerLink", page.share.id)).ok ? null : "That is as much as can be listened to in one day. Please type the rest of your answers.",
      listen: (sound, name, tell, gone) => sayAnswers({ workspaceId, sound, name, asks, outsider: true, tell, gone }),
    });
  }
  const { workspace, user } = await requireRole("EDITOR");
  const asks = asksOf(await openQuestionsOf(workspace.id, new URL(req.url).searchParams.get("postId") ?? ""));
  if (!asks.length) return recordingSays("This article has no open questions any more.");
  return takeRecording(req, {
    whose: `said:${workspace.id}:${user.id}`, max: SAID_MAX, tooBig,
    stop: async () => await aiStop(workspace.id) ?? await noEars(workspace.id, "type the answers")
      ?? ((await hit("recordingsPerUser", user.id)).ok ? null : "That is a lot of recordings in one hour. Try again a little later."),
    listen: (sound, name, tell, gone) => sayAnswers({ workspaceId: workspace.id, sound, name, asks, outsider: false, tell, gone }),
  });
}
