import { NextRequest } from "next/server";
import { requireRole } from "@/lib/acl";
import { sourceArticle } from "@/lib/article-script";
import { db } from "@/lib/db";
import { llm } from "@/lib/llm";
import { readJson, writeJson } from "@/lib/db/json";
import { countWords, durationSeconds, MAX_WORDS } from "@/lib/canvas/duration";
import { systemForOutline, systemForScript } from "@/lib/canvas/prompts";
import { pickWriterVoice, voiceForWriter } from "@/lib/voice-brief";

// streaming script (or outline) generation via Server-Sent Events.
// GET /api/scripts/[id]/generate?stage=outline|script

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { workspace } = await requireRole("EDITOR");
  const script = await db.script.findFirst({
    where: { id, channel: { workspaceId: workspace.id } },
    include: {
      channel: { include: { voiceProfiles: { select: { id: true, isDefault: true, data: true } }, audience: true, memory: { orderBy: { createdAt: "asc" } } } },
      template: true,
    },
  });
  if (!script) return new Response("not found", { status: 404 });

  const stage = req.nextUrl.searchParams.get("stage") === "outline" ? "outline" : "script";
  // The script's own voice, else the channel's default, in plain words, as every script path tells it (lib/voice-brief.ts).
  const voice = voiceForWriter(pickWriterVoice(script.channel.voiceProfiles, script.voiceProfileId)?.data);
  const audienceKQ = readJson<string[]>(script.channel.audience?.keyQuestions ?? null, []);
  const templateName = script.template?.name ?? "Flexible";
  // The channel's Memory, told as the canvas and the full run tell it (2026-12-07).
  const memory = script.channel.memory.map((m) => m.body);
  const outline = readJson<{ markdown?: string; questions?: Record<string, string> }>(script.outline ?? null, {});

  const system = stage === "outline"
    ? systemForOutline({
        channelName: script.channel.name,
        niche: script.channel.nicheDescription ?? "",
        differentiation: script.channel.differentiation ?? "",
        audienceKQ,
        voice,
        template: templateName,
        memory,
      })
    : systemForScript({
        channelName: script.channel.name,
        niche: script.channel.nicheDescription ?? "",
        voice,
        template: templateName,
        lengthGuide: "8-12 minutes (~1500-2400 words)",
        memory,
      });

  const userContent = stage === "outline"
    ? [
        `Title: ${(await (await import("@/lib/script-claims-run")).backedScript(workspace.id, script.id)).title}`,
        outline.questions?.takeaway ? `Main takeaway: ${outline.questions.takeaway}` : "",
        outline.questions?.concerns ? `Audience concerns: ${outline.questions.concerns}` : "",
        outline.questions?.points ? `Points to cover: ${outline.questions.points}` : "",
        outline.questions?.action ? `Desired viewer action: ${outline.questions.action}` : "",
      ].filter(Boolean).join("\n") + (await sourceArticle(script.id))
    : `Outline:\n\n${outline.markdown ?? "(no outline)"}${await sourceArticle(script.id)}\n\nExpand the outline into a full spoken-style script.`;

  // Build the SSE stream.
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let buffer = "";
      const answered = { provider: "", model: "" };
      try {
        for await (const chunk of llm.stream({
          purpose: "script.generate",
          model: script.model ?? script.channel.defaultModel ?? "",
          system,
          messages: [{ role: "user", content: userContent }],
          workspaceId: workspace.id,
          answeredBy: answered,
          // To the first WORD, not the first byte: a Claude model thinks before
          // it writes, and a whole script's worth of thinking can pass 45 s.
          timeoutMs: 120_000,
        })) {
          buffer += chunk;
          // Each SSE frame is `data: <json>\n\n`. We send the cumulative content
          // so reconnecting clients can pick up where they left off.
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ delta: chunk })}\n\n`));
        }

        // The mock's text is never saved (VID-05, E-VID-13): no key, or the real
        // provider failed part-way and the mock finished the stream.
        const { placeholderProblem } = await import("@/lib/studio-ai");
        const problem = await placeholderProblem({ provider: answered.provider, content: buffer }, stage === "outline" ? "The outline is unchanged." : "The script is unchanged.", workspace.id);
        if (problem) {
          controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ error: problem })}\n\n`));
          controller.close();
          return;
        }
        const { passStamp } = await import("@/lib/provenance");
        const stamp = passStamp(answered);

        // Persist the final result to the script — after keeping what it had.
        const { snapshotScript } = await import("@/lib/script-versions");
        await snapshotScript(script, stage === "outline" ? "before streamed outline" : "before streamed script");
        if (stage === "outline") {
          await db.scriptVersion.create({
            data: { scriptId: script.id, label: "outline (streamed)", outline: buffer },
          });
          await db.script.update({
            where: { id: script.id },
            data: {
              outline: writeJson({ ...outline, markdown: buffer }),
              outlineBy: stamp,
              status: "planning",
            },
          });
        } else {
          const words = countWords(buffer);
          await db.scriptVersion.create({
            data: { scriptId: script.id, label: "script (streamed)", body: buffer, wordCount: words },
          });
          await db.script.update({
            where: { id: script.id },
            data: {
              body: buffer,
              bodyBy: stamp,
              wordCount: Math.min(words, MAX_WORDS),
              durationSeconds: durationSeconds(words),
              status: "draft",
            },
          });
        }

        controller.enqueue(encoder.encode(`event: done\ndata: ${JSON.stringify({ ok: true })}\n\n`));
        controller.close();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ error: msg })}\n\n`));
        controller.close();
      }
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
    },
  });
}
