import { describe, expect, it } from "vitest";
import { repoAtlasRetryDelayMs } from "../../src/lib/repo-atlas/retry-policy.js";

describe("RepoAtlas durable retry backoff", () => {
  it("backs off Gemini enhancement attempts to give temporary 503 overload time to clear", () => {
    expect(repoAtlasRetryDelayMs("ENHANCING_AI", 1)).toBe(15_000);
    expect(repoAtlasRetryDelayMs("AI_RETRYING", 2)).toBe(30_000);
    expect(repoAtlasRetryDelayMs("AI_RETRYING", 3)).toBe(60_000);
    expect(repoAtlasRetryDelayMs("AI_RETRYING", 4)).toBe(60_000);
  });

  it("honors a longer provider Retry-After hint", () => {
    expect(repoAtlasRetryDelayMs("ENHANCING_AI", 1, 90_000)).toBe(90_000);
  });

  it("keeps non-AI processing retries on their existing short backoff", () => {
    expect(repoAtlasRetryDelayMs("ANALYZING_FILES", 1)).toBe(1_000);
    expect(repoAtlasRetryDelayMs("RETRYING", 2)).toBe(2_000);
  });
});
