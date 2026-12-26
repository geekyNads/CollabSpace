import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startGithubOAuth } from "../api/auth";

describe("GitHub-only auth API", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => vi.restoreAllMocks());
  afterEach(() => { globalThis.fetch = originalFetch; });

  it("starts the GitHub authorization flow directly", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ authorizationUrl: "https://github.com/login/oauth/authorize?state=one-time" }),
    });

    await expect(startGithubOAuth("LOGIN")).resolves.toBe("https://github.com/login/oauth/authorize?state=one-time");
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "http://localhost:5000/auth/github/start",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ intent: "LOGIN" }) }),
    );
  });
});
