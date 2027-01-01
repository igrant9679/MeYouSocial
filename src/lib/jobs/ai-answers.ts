import { jobs } from "@/lib/jobs";

/** One round of buyers' questions to the AI assistants (lib/ai-answers-run.ts). A restart goes on where it stopped: what was answered is kept. */
let registered = false;

export function registerAiAnswersJob() {
  if (registered) return;
  registered = true;
  jobs.register<{ workspaceId: string; round: string }>("ai.answers", async ({ workspaceId, round }, ctx) => {
    const { askRound } = await import("@/lib/ai-answers-run");
    await askRound(workspaceId, new Date(round), { onProgress: (f) => ctx.progress(f) });
  });
}
