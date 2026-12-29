export function repoAtlasRetryDelayMs(stage: string, attemptCount: number, retryAfterMs = 0) {
  const aiEnhancement = stage === "ENHANCING_AI" || stage === "AI_RETRYING";
  const baseDelay = aiEnhancement ? 15_000 : 1_000;
  const maxDelay = aiEnhancement ? 60_000 : 60_000;
  const exponentialDelay = Math.min(maxDelay, baseDelay * 2 ** Math.max(0, attemptCount - 1));
  return Math.max(exponentialDelay, Number.isFinite(retryAfterMs) ? Math.max(0, retryAfterMs) : 0);
}
