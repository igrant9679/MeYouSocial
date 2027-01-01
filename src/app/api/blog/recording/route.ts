import { requireRole } from "@/lib/acl";
import { cleanNotes, NOTES_MAX } from "@/lib/article-notes-text";
import { aiStop } from "@/lib/press-says";
import { hit } from "@/lib/rate-limit";
import { noEars, writeDown } from "@/lib/recording";
import { takeRecording } from "@/lib/recording-in";
import { RECORDING_MAX, tooBigLine } from "@/lib/recording-text";

export const dynamic = "force-dynamic";
export const maxDuration = 900;

/**
 * "Add a file" in an article's notes box, for a recording (lib/recording-in.ts). The words go into the box, where the person checks them:
 * nothing is kept here.
 */
export async function POST(req: Request) {
  const { workspace, user } = await requireRole("EDITOR");
  return takeRecording(req, {
    whose: `${workspace.id}:${user.id}`, max: RECORDING_MAX, tooBig: tooBigLine,
    stop: async () => await aiStop(workspace.id) ?? await noEars(workspace.id)
      ?? ((await hit("recordingsPerUser", user.id)).ok ? null : "That is a lot of recordings in one hour. Try again a little later."),
    listen: async (sound, name, tell, gone) => {
      const r = await writeDown(workspace.id, sound, name, tell, gone);
      if ("problem" in r) return { problem: r.problem };
      const notes = cleanNotes(r.text);
      return { text: notes.slice(0, NOTES_MAX), note: notes.length > NOTES_MAX ? `${r.note} It is long: only its first 17,000 words or so are there.` : r.note };
    },
  });
}
