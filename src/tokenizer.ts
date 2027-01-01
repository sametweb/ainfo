import { getEncoding, type Tiktoken } from 'js-tiktoken';

let encoder: Tiktoken | null = null;

function getEncoder(): Tiktoken {
  if (!encoder) {
    encoder = getEncoding('o200k_base');
  }
  return encoder;
}

export function countTokens(text: string): number {
  if (!text) return 0;
  try {
    return getEncoder().encode(text).length;
  } catch {
    // Safe fallback (~3.8 chars per token for English/JSON)
    return Math.ceil(text.length / 3.8);
  }
}

export function countJsonTokens(value: unknown): number {
  if (value === undefined || value === null) return 0;
  return countTokens(JSON.stringify(value));
}

/**
 * Estimates additional input cost per 1,000 agent turns for always-on context tokens.
 * Rates: Sonnet-class ~$3 / 1M input tokens, Opus-class ~$15 / 1M input tokens.
 */
export function estimateCostPer1kTurns(startupTokens: number): {
  sonnetUsd: number;
  opusUsd: number;
} {
  const millionsPer1k = (startupTokens * 1000) / 1_000_000;
  return {
    sonnetUsd: Number((millionsPer1k * 3).toFixed(2)),
    opusUsd: Number((millionsPer1k * 15).toFixed(2)),
  };
}
