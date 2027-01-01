import { requireRole } from "@/lib/acl";
import { noAnswerSays, aiStop } from "@/lib/press-says";
import { hit } from "@/lib/rate-limit";
import { examplePost, type Example } from "@/lib/social/example-post";
import { readChoices } from "@/lib/social/post-choices";

export const dynamic = "force-dynamic";

/** Automatic posts → "Write an example". A route and not a server action: those run one at a time, and Save must not wait behind it. It keeps nothing. */
export async function POST(req: Request) {
  const { workspace, user } = await requireRole("ADMIN");
  const say = (r: Example) => Response.json(r, { headers: { "cache-control": "private, no-store" } });
  const body = (await req.json().catch(() => null)) as { choices?: unknown; ideaId?: unknown } | null;
  if (!body) return say({ ok: false, message: "That didn't arrive whole. Press the button again." });
  try {
    const stopped = await aiStop(workspace.id);
    if (stopped) return say({ ok: false, message: stopped });
    if (!(await hit("examplesPerUser", user.id)).ok) return say({ ok: false, message: "That is a lot of examples in one hour. Try again a little later." });
    return say(await examplePost(workspace.id, readChoices(body.choices), typeof body.ideaId === "string" && body.ideaId ? body.ideaId : null));
  } catch (e) {
    console.warn(`[example-post] ${workspace.id}: ${e instanceof Error ? e.message : e}`);
    return say({ ok: false, message: await noAnswerSays(workspace.id, "No example could be written just now.", true).catch(() => "No example could be written just now. Try again in a few minutes.") });
  }
}
