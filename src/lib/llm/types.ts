// LLM provider abstraction. Every provider — real or mock —
// implements this interface so the router can swap them transparently.

export type LLMMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type LLMRequest = {
  model: string;
  messages: LLMMessage[];
  /** ⚠ Gemini only. The current Claude models refuse any non-default value (a 400), so the Anthropic provider never sends it. */
  temperature?: number;
  /** Bounds the ANSWER. Both real providers add room for the model's own reasoning on top. */
  maxTokens?: number;
  /**
   * How hard a Claude model should work on this call (`output_config.effort`).
   * Unset = the provider's rule: "low" for a short answer (a cap of 1,500 tokens
   * or less), "medium" otherwise. Set it only where a call needs more than that.
   * Gemini ignores it.
   */
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  /** Optional system prompt; merged with messages by the provider. */
  system?: string;
  /**
   * A STABLE prefix of the system prompt that the provider may cache between
   * calls (E-ENG-08): Anthropic marks it `cache_control: ephemeral`; others get
   * it prepended to `system`. Put only what doesn't change turn to turn here —
   * any change to it is a cache miss.
   */
  systemCached?: string;
  /** Multi-tenant: resolve the provider key for THIS workspace (its own key
   *  wins over the platform's). Omitted = platform/global key. */
  workspaceId?: string;
  /**
   * Hard timeout for the provider call. Default 45s — right for interactive
   * surfaces, WRONG for long-form generation: claude-sonnet writing a
   * 4000-token article takes longer than that, and on 2026-08-21 both of CF's
   * first autonomous drafts timed out at 45s, fell back to the mock, and the
   * canned mock prose was stored as real articles. Callers producing articles
   * or multi-part output should pass 120–180s.
   */
  timeoutMs?: number;
  /**
   * Streaming only: the router writes who is answering here — the provider and
   * model it picked, then provider "mock" if the real one fails and the mock
   * takes over (E-VID-13). `complete()` stamps `LLMResponse.provider`; a stream
   * has nowhere else to say it.
   */
  answeredBy?: { provider: string; model?: string };
  /**
   * The router refuses every call for a globally paused workspace
   * (GenerationPausedError). Only the assistant's own conversation sets this:
   * a paused workspace must still be able to ask what is going on and to
   * de-escalate — its tools are gated separately (lib/assistant/tools.ts).
   */
  allowWhilePaused?: boolean;
  /**
   * What the call is FOR — a lib/ai-spend.ts PURPOSE_LABEL key ("article.draft",
   * "assistant"…). Metered with the call, so Usage can say what the tokens went
   * on (E-ENG-07). Every call site names one.
   */
  purpose?: string;
  /** This call writes what readers see, or doesn't, whatever its purpose says (lib/writing-language.ts). */
  forReaders?: boolean;
  /** Write in this language, not the workspace's: an article made in another one (`BlogPost.language`). */
  language?: string | null;
};

export type LLMResponse = {
  model: string;
  content: string;
  /**
   * Which provider actually answered — "anthropic", "google", or "mock".
   *
   * ⚠ Set by the ROUTER, not by the provider, because the fallback is the whole
   * point: a real provider that times out or 401s is silently retried against
   * the mock, so the provider a caller asked for is not evidence of who replied.
   *
   * The house rule is "a mock must be nameable" — ImageGenResult.provider and
   * VideoRenderResult.provider already carry it so the UI can say "this is a
   * placeholder" and stop saying it once it isn't. Text had no equivalent, which
   * is why a keyless workspace could show fabricated prose with nothing marking
   * it. Any surface that puts generated text in front of someone must check this.
   */
  provider?: string;
  /** Approximate; providers may report exact counts. */
  inputTokens?: number;
  outputTokens?: number;
  /** Of `inputTokens`, how many were read from the provider's prompt cache (E-ENG-08). */
  cachedInputTokens?: number;
  /**
   * What the call cost in USD, as the PROVIDER reported it — only OpenRouter does (its
   * `usage.cost`). A measured figure, kept apart from the operator-priced estimate (INVARIANTS
   * "money only at the operator's prices"): never computed here, never guessed.
   */
  costUsd?: number;
  /**
   * Set by the router when the workspace's SECOND WRITER answered (roadmap step 3b, lib/llm/second-writer.ts): `for`
   * is the provider that refused, `model` the second that wrote. `provider` and `model` above then name the second.
   */
  standIn?: { model: string; for: string };
};

export interface LLMProvider {
  /** Unique provider id, e.g. "anthropic" | "openai" | "mock". */
  id: string;
  /** Models this provider can serve, e.g. ["claude-sonnet","claude-opus"]. */
  supports(model: string): boolean;
  /** One-shot completion. */
  complete(req: LLMRequest): Promise<LLMResponse>;
  /** Streaming completion — yields text deltas. */
  stream(req: LLMRequest): AsyncIterable<string>;
}

export type ModelDescriptor = {
  id: string;            // canonical id used in code/UI/router (e.g. "claude-sonnet")
  provider: string;      // provider id
  label: string;         // for UI
  family: string;        // claude | gpt | gemini | deepseek | grok | kimi | minimax | mock
  // selection guidance
  speed: "fast" | "balanced" | "slow";
  lengthAdherence: "loose" | "medium" | "strict";
  style: string;         // short human-readable note
};
