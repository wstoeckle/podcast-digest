// Pure model / effort settings for the Claude calls. No SDK import, so the
// rules are unit-testable without a network or a key.

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

// Pin known-compatible versions. Override live and batch models independently.
export const DEFAULT_MODEL = 'claude-opus-5-6';
export const DEFAULT_OVERNIGHT_MODEL = DEFAULT_MODEL;

/**
 * Effort replaces thinking budgets on current models and is the main
 * cost/latency dial. The digest is careful reading of a long transcript;
 * follow-up answers are short chat, where `low` keeps time-to-first-token down.
 */
export const DEFAULT_DIGEST_EFFORT: Effort = 'medium';
export const DEFAULT_ASK_EFFORT: Effort = 'low';

/** Thinking counts toward max_tokens, so leave room for it as well as the reply. */
export const DIGEST_MAX_TOKENS = 16_000;
export const ASK_MAX_TOKENS = 8_000;

/** Server-side refusal fallbacks (beta): a declined request is retried on another model. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export function resolveModel(raw: string | undefined, fallback = DEFAULT_MODEL): string {
  return raw?.trim() || fallback;
}

export function resolveEffort(raw: string | undefined, fallback: Effort): Effort {
  const v = raw?.trim().toLowerCase();
  return EFFORTS.find((e) => e === v) ?? fallback;
}

/** Claude 3.x, Haiku 4.5 and Sonnet 4.5 reject `output_config.effort`. */
export function acceptsEffort(model: string): boolean {
  return !/^claude-(3|haiku-4|sonnet-4-5)/.test(model);
}

/**
 * Models whose safety classifiers can decline a request and that support
 * `fallbacks: "default"`: Opus 5.x, Sonnet 5.5 and 5.6, and Fable 5.x. Haiku 5.5
 * has no server-side fallback, and older models don't take the parameter.
 */
export function acceptsFallbacks(model: string): boolean {
  return /^claude-(opus-5|sonnet-5-[56]|fable-5)/.test(model);
}
