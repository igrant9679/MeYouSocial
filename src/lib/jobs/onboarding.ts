import { inventedIn } from "@/lib/draft-claims";
import { hasBlank } from "@/lib/idea-words";
import { jobs } from "@/lib/jobs";
import { keptReply } from "@/lib/jobs/kept-reply";
import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { youtubeFor } from "@/lib/youtube";
import { llm, resolveUsableModel } from "@/lib/llm";
import { writeJson } from "@/lib/db/json";
import { AUDIENCE_BASELINE } from "@/lib/audience-baseline";
import { BASELINE_VOICE } from "@/lib/voice-brief";
import { endAtSentence } from "@/lib/sentence-cut";
import { cleanTitle, stripListMarker } from "@/lib/list-marker";
import { failedRetrainData, retrainTarget, retrainedData } from "@/lib/voice-retrain";
import { saveVersion, voiceSnapshot } from "@/lib/profile-versions";

// Onboarding background jobs.
//   • voice    — trains a VoiceProfile from the channel's top videos.
//   • audience — generates an AudienceAvatar.
//   • ideas    — produces 10 starter ideas based on outlier competitor videos.
//
// In mock mode these all run in-process within ~2-3 seconds and use the mock LLM/YouTube
// providers, which behave like the real thing from the app's POV. With real providers wired
// up later, the same handlers will run for ~minutes (per spec target).

// onDemand: a person pressed Generate — a failure is reported, not swallowed (tracker #27).
// by: who started it (Link and retrain), so the voice version it keeps says who.
type Payload = { channelId: string; onDemand?: boolean; by?: string };

/** The most one section of an audience profile keeps — about 140 words; longer answers end at their last whole sentence inside it. */
export const AUDIENCE_SECTION_MAX = 900;

let registered = false;

export function registerOnboardingJobs() {
  if (registered) return;
  registered = true;

  jobs.register<Payload>("onboarding.voice", async ({ channelId, by }, ctx) => {
    await ctx.progress(0.1);
    const channel = await db.channel.findUnique({ where: { id: channelId } });
    if (!channel) return;

    // ⚠ Which profile, and whether it is written at all (lib/voice-retrain.ts, 2026-12-07). Link and retrain runs this
    // job too: it retrains the channel's DEFAULT profile, never makes a second default, and a profile that exists is
    // written only by a trained answer — kept as a version — so a retrain that fails leaves the voice as it was (the
    // audience job's rule). Before, it wrote the starting settings over a trained voice first, with no version.
    const target = retrainTarget(channelId, await db.voiceProfile.findMany({
      where: { channelId },
      orderBy: { createdAt: "asc" },
      select: { id: true, isDefault: true, data: true },
    }));

    // A NEW profile gets a baseline first so the UI completes even if the LLM call
    // fails later (an existing one is left alone until a trained answer, above). `source` says plainly that nothing has trained it yet — a
    // generic baseline rendered with no marker reads as a trained profile, and
    // baselineVoice() is entirely invented ("30s", "warm-curious", "Here's the
    // thing —"). Overwritten below the moment real material is found.
    let voiceData: Record<string, unknown> = {
      ...baselineVoice(channel.nicheDescription ?? ""),
      source: { trained: false, reason: "No channel material read yet." },
    };
    const writeVoice = async (trained = false) => {
      if (target.existing) {
        if (!trained) {
          const why = (voiceData.source as { reason?: string } | undefined)?.reason ?? "not trained";
          // Never trained before: it takes the new reason, so the page says why now. Trained: left as it was.
          const reasoned = failedRetrainData(target.existing.data, voiceData.source as Record<string, unknown>);
          if (reasoned) await db.voiceProfile.update({ where: { id: target.id }, data: { data: writeJson(reasoned) } });
          ctx.log(`voice: kept the profile as it was${reasoned ? " (still untrained; its reason updated)" : ""} — ${why}`);
          return;
        }
        const next = retrainedData(target.existing.data, voiceData);
        await db.voiceProfile.update({
          where: { id: target.id },
          data: { data: writeJson(next), ...(target.makeDefault ? { isDefault: true } : {}) },
        });
        await saveVersion({
          kind: "voice", profileId: target.id, channelId, snapshot: voiceSnapshot(JSON.stringify(next)),
          label: "Retrained from the linked YouTube channel", userId: by ?? null, before: voiceSnapshot(target.existing.data),
        });
        return;
      }
      await db.voiceProfile.upsert({
        where: { id: target.id },
        update: { data: writeJson(voiceData), isDefault: true },
        create: { id: target.id, channelId, label: "Default voice", isDefault: true, data: writeJson(voiceData) },
      });
    };
    if (!target.existing) await writeVoice();
    await ctx.progress(0.3);

    if (channel.linkedYoutubeId) {
      // ⚠ Guarded for the same reason as the competitor loop in onboarding.ideas:
      // listVideos throws on any non-2xx, including the ordinary case of a
      // channel with no public uploads playlist (404). Unguarded, that killed
      // the job here too — less visibly, because the baseline profile written
      // above already makes step 5 report "Voice profile ✓". The profile would
      // simply stay untrained forever with nothing saying why.
      let videos: Awaited<ReturnType<ReturnType<typeof youtubeFor>["listVideos"]>> = [];
      let unreadable = "";
      try {
        videos = await youtubeFor(channel.workspaceId).listVideos(channel.linkedYoutubeId, 25);
      } catch (e) {
        unreadable = e instanceof Error ? e.message : String(e);
        ctx.log(`voice: could not read the linked channel — ${unreadable}`);
        console.warn(`[onboarding.voice] listVideos failed for ${channel.linkedYoutubeId}:`, unreadable);
      }

      // ⚠ TRAINS ON TITLES + DESCRIPTIONS, NOT TRANSCRIPTS — deliberate, and it
      // is what makes this job work at all. `getTranscript` returns null on the
      // real provider (caption download needs OAuth with youtube.force-ssl, not
      // an API key), and the old gate additionally required 3 videos of 180s+.
      // A Shorts-heavy channel therefore hit BOTH walls: the LLM branch never
      // ran and the stored profile stayed a generic placeholder that looked
      // trained. Titles and descriptions are the creator's own writing, come
      // back on every listVideos call, and a 30-second video's title is no less
      // authored than a 20-minute one's — so no duration filter.
      const corpus = videos
        .map((v) => [v.title, (v.description ?? "").slice(0, 600)].filter(Boolean).join("\n").trim())
        .filter((t) => t.length > 0);

      // Kept opportunistically: the mock provider does return transcripts, and
      // a future OAuth scope would too. Absent, the profile is titles-only and
      // says so rather than pretending otherwise.
      const transcripts = (
        await Promise.all(videos.slice(0, 5).map((v) => youtubeFor(channel.workspaceId).getTranscript(v.id)))
      ).filter(Boolean) as string[];

      ctx.log(`voice: ${corpus.length}/${videos.length} videos with text, ${transcripts.length} transcripts`);
      await ctx.progress(0.5);

      if (unreadable) {
        // Distinct from "too few videos": nothing was read at all, and saying
        // "only 0 video(s) with readable text" would point at the wrong problem.
        voiceData = {
          ...voiceData,
          source: { trained: false, reason: `The linked YouTube channel could not be read (${unreadable}).` },
        };
        await writeVoice();
      } else if (corpus.length < 3) {
        voiceData = {
          ...voiceData,
          source: { trained: false, reason: `Only ${corpus.length} video(s) with readable text on the linked channel — need at least 3.` },
        };
        await writeVoice();
      } else {
        const basis = transcripts.length ? "transcripts plus video titles and descriptions" : "video titles and descriptions";
        // A model this workspace can reach (ENG-06): the channel default alone
        // sent a Gemini-only workspace to Anthropic, and the mock answered.
        const model = await resolveUsableModel(channel.defaultModel ?? "", channel.workspaceId, "onboarding");
        try {
          const completion = await keptReply(ctx, "onboarding:voice", () => llm.complete({
            purpose: "onboarding",
            // ⚠ NOT a hard-coded model. These three jobs used to pin
            // "claude-sonnet" while every other generation path resolves
            // `channel.defaultModel` first — so pointing a channel at Gemini
            // silently did nothing here, the call went to an Anthropic key that
            // was out of credit, and the router's fallback-to-mock turned a
            // "re-train from real data" into invented text with no error.
            model,
            timeoutMs: 120_000,
            // The system prompt names the evidence and forbids inventing past
            // it. Titles and descriptions show diction, hooks and framing; they
            // show NOTHING about cadence, energy or pacing, and a model asked
            // for a "voice profile" will happily supply all three anyway.
            system:
              "You build a structured voice profile for a video creator from their own written material." +
              " Ground every claim in the supplied text. Where the material cannot evidence something —" +
              " spoken cadence, energy or pacing cannot be inferred from titles and descriptions —" +
              " say \"not evidenced by the available material\" rather than guessing.",
            messages: [
              {
                role: "user",
                content:
                  `Niche: ${channel.nicheDescription}\n` +
                  `Presentation style: ${channel.presentationStyle}\n` +
                  `Material below is: ${basis}.\n\n` +
                  (transcripts.length ? `Transcripts:\n${transcripts.join("\n\n---\n\n").slice(0, 6000)}\n\n` : "") +
                  `Video titles and descriptions (${corpus.length} videos):\n${corpus.join("\n\n---\n\n").slice(0, 8000)}\n\n` +
                  `Return a profile covering archetype, delivery, rhetoric, diction and extras.`,
              },
            ],
            workspaceId: channel.workspaceId,
          }));
          // ⚠ A mock "profile" was stored and marked trained (ENG-06). Only a
          // real provider's answer trains the voice; the record names who replied.
          voiceData = completion.provider === "mock" || !completion.content.trim()
            ? { ...voiceData, source: { trained: false, reason: "No AI provider this workspace can use answered (a key is missing under Settings → Keys, or it timed out), so the voice was not trained." } }
            : {
                ...voiceData,
                summary: completion.content,
                source: { trained: true, basis, videos: corpus.length, transcripts: transcripts.length, model: completion.model, provider: completion.provider },
              };
          await writeVoice((voiceData.source as { trained?: boolean }).trained === true);
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          ctx.log(`voice: LLM enrichment failed, keeping baseline. ${message}`);
          voiceData = { ...voiceData, source: { trained: false, reason: `The model call failed: ${message.slice(0, 200)}` } };
          await writeVoice();
        }
      }
    }
    await ctx.progress(1);
  });

  jobs.register<Payload>("onboarding.audience", async ({ channelId }, ctx) => {
    await ctx.progress(0.1);
    const channel = await db.channel.findUnique({ where: { id: channelId } });
    if (!channel) return;

    // ALWAYS create a baseline first so the UI doesn't hang if the LLM call fails.
    // ⚠ It is generic text, not research about this audience — `placeholder`
    // says so on the page until a real answer (or a person) replaces it.
    // The sentences themselves live in lib/audience-baseline.ts, so the readers
    // that must not take them for knowledge compare against the same text.
    const baseline = {
      demographics:    writeJson({ summary: AUDIENCE_BASELINE.demographics(channel.nicheDescription), placeholder: true }),
      psychographics:  writeJson({ summary: AUDIENCE_BASELINE.psychographics, placeholder: true }),
      onlineBehavior:  writeJson({ summary: AUDIENCE_BASELINE.onlineBehavior, placeholder: true }),
      offlineBehavior: writeJson({ summary: AUDIENCE_BASELINE.offlineBehavior, placeholder: true }),
      keyQuestions:    writeJson([...AUDIENCE_BASELINE.keyQuestions]),
    };
    // A refresh of an avatar that exists keeps it until a real answer replaces
    // it — the baseline used to overwrite a hand-written avatar first, so a
    // failed model call left generic text where the team's work had been.
    const prior = await db.audienceAvatar.findUnique({ where: { channelId } });
    if (!prior) await db.audienceAvatar.create({ data: { channelId, ...baseline } });
    await ctx.progress(0.4);

    try {
      const source = channel.linkedYoutubeId
        ? `Top videos: ${(await youtubeFor(channel.workspaceId).listVideos(channel.linkedYoutubeId, 5)).map((v) => v.title).join("; ")}`
        : `Description: ${channel.nicheDescription}`;
      const completion = await keptReply(ctx, "onboarding:audience", async () => llm.complete({
        purpose: "onboarding",
        // See the note in onboarding.voice — a model this workspace can reach.
        model: channel.defaultModel ?? "",
        system: "You generate audience avatars with demographics, psychographics, online behavior, offline behavior, and key questions.",
        messages: [{ role: "user", content: `Niche: ${channel.nicheDescription}\n${source}\n\nDifferentiation: ${channel.differentiation}\n\nProduce a JSON object with fields: demographics, psychographics, onlineBehavior, offlineBehavior (each a short paragraph of plain sentences, at most 90 words — a string, not a list or an object), keyQuestions (array of 5 strings). Respond with the JSON object only.` }],
        workspaceId: channel.workspaceId,
        timeoutMs: 120_000,
      }));
      // ⚠ Mock text never replaces the placeholder (ENG-06), and the answer is
      // read as the JSON it was asked for — the raw JSON string used to land
      // in Demographics while the other four sections kept the baseline.
      if (completion.provider === "mock") throw new Error("no AI provider this workspace can use answered");
      const parsed = (() => {
        try {
          const m = completion.content.match(/\{[\s\S]*\}/);
          return m ? (JSON.parse(m[0]) as Record<string, unknown>) : null;
        } catch {
          return null;
        }
      })();
      if (!parsed) throw new Error("the model's answer wasn't the JSON asked for");
      // ⚠ Shortened at a sentence end, never mid-word: a flat 600-character cut stored
      // paragraphs that stopped at "…'best alternati" (2026-11-18, CommunityForce). The
      // prompt asks for about 90 words; this is the backstop when a model writes more.
      const text = (v: unknown) => (typeof v === "string" && v.trim() ? writeJson({ summary: endAtSentence(v, AUDIENCE_SECTION_MAX) }) : undefined);
      const questions = Array.isArray(parsed.keyQuestions) ? parsed.keyQuestions.filter((q): q is string => typeof q === "string" && Boolean(q.trim())).slice(0, 5) : [];
      const avatar = await db.audienceAvatar.update({
        where: { channelId },
        data: {
          demographics: text(parsed.demographics),
          psychographics: text(parsed.psychographics),
          onlineBehavior: text(parsed.onlineBehavior),
          offlineBehavior: text(parsed.offlineBehavior),
          ...(questions.length ? { keyQuestions: writeJson(questions) } : {}),
        },
      });
      // Kept as a version (E-SET-07): a refresh can be compared and undone.
      const { audienceSnapshot, saveVersion } = await import("@/lib/profile-versions");
      await saveVersion({
        kind: "audience", profileId: avatar.id, channelId, snapshot: audienceSnapshot(avatar),
        label: prior ? "Refreshed from YouTube" : "Generated", before: prior ? audienceSnapshot(prior) : null,
      });
    } catch (e) {
      ctx.log(`audience: LLM enrichment failed, keeping ${prior ? "the avatar as it was" : "the baseline"}. ${e instanceof Error ? e.message : e}`);
    }
    await ctx.progress(1);
  });

  jobs.register<Payload>("onboarding.ideas", async ({ channelId, onDemand }, ctx) => {
    await ctx.progress(0.1);
    const channel = await db.channel.findUnique({
      where: { id: channelId },
      include: { competitors: true, channelStats: { orderBy: { capturedAt: "desc" }, take: 20 } },
    });
    if (!channel) return;

    // surface own-channel perf trends into idea generation.
    let perfHint = "";
    // Only rows tied to a real YouTube video id — the rest were invented by the
    // old "Sync stats now" (VID-08), and must not steer ideas as "retention".
    const realStats = channel.channelStats.filter((s) => /^[A-Za-z0-9_-]{11}$/.test(s.videoYoutubeId ?? ""));
    if (realStats.length > 0) {
      const top = realStats.slice(0, 5);
      const avgRet = top.reduce((a, s) => a + (s.retentionProxy ?? 0), 0) / top.length;
      perfHint = `\nOwn-channel performance hint: avg retention ${(avgRet * 100).toFixed(0)}% across the last ${top.length} tracked uploads. Bias new ideas toward formats that hold attention.`;
    }

    // ⚠ SEED THE BASELINE FIRST. This block is the safety net that lets the
    // wizard's step 5 complete, and it used to sit AFTER the competitor pull —
    // i.e. downstream of the most failure-prone code in the job. On 2026-07-31
    // one competitor with no public uploads playlist (404 from playlistItems)
    // threw out of the loop below, so the "ALWAYS" net never ran: 0 ideas, and
    // step 5 sat on "Generating…" indefinitely because nothing reads job state.
    // Anything that can throw must come after this, never before it.
    const baselineIdeas = [
      "Why everything you know about this is wrong",
      "The 80/20 nobody talks about",
      "I tried this for 30 days — here's what happened",
      "Stop doing this. Do this instead.",
      "What experts get wrong about this",
    ];
    const existingIdeaCount = await db.idea.count({ where: { channelId } });
    if (existingIdeaCount === 0) {
      for (const title of baselineIdeas) {
        await db.idea.create({
          data: {
            channelId,
            title,
            strategy: PLACEHOLDER_STRATEGY,
            // ⚠ NO INVENTED SCORE. This used to write `2 + Math.random() * 4`,
            // so a placeholder landed in the list wearing a "4.7x outlier"
            // badge indistinguishable from one computed off real competitor
            // views. null renders as "—x", which is the truth: nothing measured
            // this.
            outlierScore: null,
            suggestedLength: "8–12 min",
            topic: channel.nicheDescription?.slice(0, 80) ?? null,
          },
        });
      }
    }
    await ctx.progress(0.3);

    // Pull recent videos from each competitor and grab the strongest outlier.
    // ⚠ Guarded PER COMPETITOR. A channel can be perfectly real and still fail
    // here — no public uploads playlist 404s, a deleted channel 404s, quota
    // 403s — and one such competitor must not cost the other four their videos.
    const candidates: { title: string; outlier: number; source: string }[] = [];
    for (const c of channel.competitors) {
      if (!c.youtubeId) continue;
      try {
        const videos = await youtubeFor(channel.workspaceId).listVideos(c.youtubeId, 8);
        const avgViews = videos.reduce((a, v) => a + v.views, 0) / Math.max(1, videos.length);
        for (const v of videos) {
          candidates.push({
            title: v.title,
            outlier: v.views / Math.max(1, avgViews),
            source: c.youtubeHandle ?? c.youtubeId ?? "",
          });
        }
      } catch (e) {
        // Name the competitor. A silent skip here is what made the original
        // failure impossible to diagnose from the outside.
        const who = c.youtubeHandle ?? c.youtubeId ?? "unknown";
        ctx.log(`ideas: skipping competitor ${who} — ${e instanceof Error ? e.message : e}`);
        console.warn(`[onboarding.ideas] competitor ${who} unreadable, continuing:`, e instanceof Error ? e.message : e);
      }
    }
    candidates.sort((a, b) => b.outlier - a.outlier);
    await ctx.progress(0.6);

    const seed = candidates.slice(0, 10);
    await ctx.progress(0.65);

    // What people are discussing about the niche now (Reach, growth part dc):
    // Reddit, public social posts (YouTube among them) and the web, numbered.
    // Kept as a step, so a retry that reuses the kept reply below also reuses
    // the numbers that reply cites. Nothing heard = the prompt as it was.
    const { listenForIdeas, heardBlock, sourcesRule, evidenceFor } = await import("@/lib/idea-listening");
    const heard = await ctx.once("onboarding:ideas:heard", () => listenForIdeas(channel.workspaceId, channel.nicheDescription || channel.name));
    const heardText = await heardBlock(heard.signals);
    if (heard.notes.length) ctx.log(`ideas: not reached while listening — ${heard.notes.join("; ")}`);
    await ctx.progress(0.7);

    try {
      const completion = await keptReply(ctx, "onboarding:ideas", async () => llm.complete({
        purpose: "onboarding",
        // See the note in onboarding.voice — a model this workspace can reach.
        model: channel.defaultModel ?? "",
        system:
          "You convert outlier video titles into 10 fresh idea titles for a creator in a related niche, preserving each one's hook structure. " +
          "A seed's own figures and results belong to its maker: never carry one over, and never put a figure, a study, a customer's name or a result in a title or a strategy unless the niche, the differentiation or a numbered discussion states it." +
          (heard.signals.length ? " Ideas may also answer the numbered discussions supplied — the questions and complaints people are posting about the niche. " : " ") +
          (await sourcesRule(heard.signals.length > 0)),
        messages: [
          {
            role: "user",
            content:
              `Creator niche: ${channel.nicheDescription}\nDifferentiation: ${channel.differentiation}${perfHint}\n` +
              (seed.length ? `Outlier seeds:\n${seed.map((s, i) => `${i + 1}. (${s.outlier.toFixed(1)}x) ${s.title}`).join("\n")}\n\n` : "No competitor outliers could be read; work from the niche alone.\n\n") +
              (heardText ? `${heardText}\n\n` : "") +
              `Respond with a JSON array only: [{"title": "...", "strategy": "...", "seed": <the seed number it adapts, or null>, "sources": [<the discussion numbers it answers>]}].`,
          },
        ],
        workspaceId: channel.workspaceId,
        timeoutMs: 120_000,
      }));
      // ⚠ Mock ideas were stored next to real ones, each wearing the i-th
      // seed's outlier figure whichever seed it came from, and a model
      // preamble ("Here are 10 ideas:") became an idea (IDE-04).
      if (completion.provider === "mock") throw new Error("no AI provider this workspace can use answered");
      const { channelGiven } = await import("@/lib/script-claims-run");
      const given = `${await channelGiven(channel.workspaceId, channel)}\n${heardText ?? ""}`;
      const items = (() => {
        try {
          const m = completion.content.match(/\[[\s\S]*\]/);
          return m ? (JSON.parse(m[0]) as unknown[]) : [];
        } catch {
          return [];
        }
      })();
      // stripListMarker, not /^[*\-\d.\s]+/: the old greedy class ate the sign
      // off a title that opens with one ("-40% churn" became "40% churn").
      const lines = items
        .filter((x): x is { title: string; strategy?: unknown; seed?: unknown; sources?: unknown } => Boolean(x) && typeof (x as { title?: unknown }).title === "string")
        .map((x) => ({
          title: cleanTitle(stripListMarker(x.title), 200),
          strategy: typeof x.strategy === "string" && x.strategy.trim() ? x.strategy.trim().slice(0, 500) : null,
          // The seed the model SAYS it adapted, checked against the list.
          seed: typeof x.seed === "number" && Number.isInteger(x.seed) && x.seed >= 1 && x.seed <= seed.length ? seed[x.seed - 1] : null,
          // The discussions it answers — only numbers that were listed (Reach).
          evidence: evidenceFor(x.sources, heard.signals),
        }))
        .filter((x) => x.title)
        // A title that states a figure nobody gave would become the script's.
        .filter((x) => !hasBlank(x.title) && !inventedIn(x.title, given).length)
        .map((x) => (x.strategy && inventedIn(x.strategy, given).length ? { ...x, strategy: null } : x))
        .slice(0, 10);
      if (!lines.length) throw new Error("the model's answer held no ideas in the JSON asked for, or only ones that state a figure nobody gave it");

      // Every engine-written idea carries a Topic (Topics as the spine,
      // 2026-09-21): matched by keyword against the workspace's active Topics,
      // computed here and labelled on the board as such. No match = untagged,
      // which the "No topic yet" lane shows; never a guess stored as a fact.
      const { matchTopic, prepareTopics } = await import("@/lib/topic-match");
      const preparedTopics = prepareTopics(
        await db.topic.findMany({ where: { workspaceId: channel.workspaceId, status: "active" }, select: { id: true, name: true, keywords: true } }),
      );
      // All or nothing, once per job (ENG-22): a container killed halfway through
      // this loop used to leave five ideas, and the retry wrote all ten again.
      const writes: Prisma.PrismaPromise<unknown>[] = [];
      for (const { title, strategy, seed: from, evidence } of lines) {
        writes.push(db.idea.create({
          data: {
            channelId,
            title,
            evidence,
            topicId: matchTopic(`${title} ${strategy ?? ""}`, preparedTopics)?.id ?? null,
            strategy: strategy ?? (from ? `Adapts "${from.title.slice(0, 120)}" (${from.source}).` : null),
            // The score is the real outlier ratio (competitor views over that
            // competitor's average) of the seed THIS idea adapts — never the
            // i-th seed by position. An idea with no seed has no measurement
            // behind it: null renders as "—x".
            outlierScore: from?.outlier ?? null,
            suggestedLength: "8–12 min",
            topic: channel.nicheDescription?.slice(0, 80) ?? null,
          },
        }));
      }
      // Real ideas are in: the untouched generic placeholders go.
      writes.push(db.idea.deleteMany({ where: { channelId, status: "new", strategy: PLACEHOLDER_STRATEGY, title: { in: baselineIdeas } } }));
      await ctx.once("onboarding:ideas:saved", async () => { await db.$transaction(writes); return lines.length; });
    } catch (e) {
      ctx.log(`ideas: LLM enrichment failed, keeping baseline. ${e instanceof Error ? e.message : e}`);
      // Pressed by a person: fail the job with the real reason, so the activity
      // light says it instead of finishing "done" with nothing new (tracker #27).
      if (onDemand) {
        const { whyNoAiReply } = await import("@/lib/llm/provider-health");
        const why = /no AI provider/.test(e instanceof Error ? e.message : "") ? await whyNoAiReply(channel.workspaceId) : (e instanceof Error ? e.message : String(e));
        throw new Error(`No new video ideas were written. ${why}`);
      }
    }
    await ctx.progress(1);
  });
}

/** Marks the five generic starter ideas, so real ones can replace them. */
const PLACEHOLDER_STRATEGY = "Placeholder — generic hook, not derived from this channel or its competitors.";

/** The setup's starting voice (one definition, lib/voice-brief.ts, which leaves it out once the voice is trained). */
function baselineVoice(niche: string): Record<string, unknown> {
  return { ...BASELINE_VOICE, extras: { ...BASELINE_VOICE.extras, niche } };
}
