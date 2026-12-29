import { afterEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { embedGeminiContents, generateGeminiContent, GeminiApiError } from "../../src/services/gemini.service.js";
import { embedKnowledgeTexts, knowledgeEmbeddingsEnabled } from "../../src/lib/knowledge-embeddings.js";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("central Gemini API service", () => {
  it("routes every active AI feature through the centralized service", async () => {
    const [project, architecture, embeddings] = await Promise.all([
      readFile(new URL("../../src/services/ai.service.ts", import.meta.url), "utf8"),
      readFile(new URL("../../src/lib/repo-atlas/enhance.ts", import.meta.url), "utf8"),
      readFile(new URL("../../src/lib/knowledge-embeddings.ts", import.meta.url), "utf8"),
    ]);
    expect(project).toContain("generateGeminiContent");
    expect(architecture).toContain("generateGeminiContent");
    expect(embeddings).toContain("embedGeminiContents");
    expect(project).not.toMatch(/fetch\s*\(/);
    expect(architecture).not.toMatch(/fetch\s*\(/);
    expect(embeddings).not.toMatch(/fetch\s*\(/);
  });

  it("uses shared Gemini credentials for generation and embedding features", async () => {
    vi.stubEnv("GEMINI_API_KEY", "shared-secret");
    vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    vi.stubEnv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-test");
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("batchEmbedContents")) return new Response(JSON.stringify({ embeddings: [{ values: Array(768).fill(0.25) }] }), { status: 200 });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{\"ok\":true}" }] } }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(generateGeminiContent({ prompt: "x", temperature: 0, maxOutputTokens: 10 })).resolves.toBe('{"ok":true}');
    expect(await embedKnowledgeTexts(["knowledge"], "RETRIEVAL_DOCUMENT")).toHaveLength(1);
    expect(knowledgeEmbeddingsEnabled()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) expect(new Headers((init as RequestInit).headers).get("x-goog-api-key")).toBe("shared-secret");
  });

  it("does not retry quota exhaustion (HTTP 429)", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key"); vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    const fetchMock = vi.fn(async () => new Response("quota", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(generateGeminiContent({ prompt: "x", temperature: 0, maxOutputTokens: 10 })).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("preserves the provider Retry-After hint for a transient HTTP 503", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key"); vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("overloaded", { status: 503, headers: { "retry-after": "45" } })));
    await expect(generateGeminiContent({ prompt: "x", temperature: 0, maxOutputTokens: 10, maxAttempts: 1 }))
      .rejects.toMatchObject({ status: 503, retryable: true, retryAfterMs: 45_000 });
  });

  it("retries one transient server error, then reports the provider failure", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key"); vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    const fetchMock = vi.fn(async () => new Response("unavailable", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(generateGeminiContent({ prompt: "x", temperature: 0, maxOutputTokens: 10 })).rejects.toBeInstanceOf(GeminiApiError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("supports a single provider attempt when BullMQ owns Architecture retries", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key"); vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    const fetchMock = vi.fn(async () => new Response("unavailable", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(generateGeminiContent({ prompt: "x", temperature: 0, maxOutputTokens: 10, maxAttempts: 1 })).rejects.toBeInstanceOf(GeminiApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a timed out request once", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key"); vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    const fetchMock = vi.fn(async () => { throw new DOMException("timed out", "TimeoutError"); });
    vi.stubGlobal("fetch", fetchMock);
    await expect(generateGeminiContent({ prompt: "x", temperature: 0, maxOutputTokens: 10 })).rejects.toThrow("timed out");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps Architecture provider requests bounded to one 25-second attempt and logs only safe transport details", async () => {
    vi.stubEnv("GEMINI_API_KEY", "secret-must-not-be-logged"); vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    const fetchMock = vi.fn(async () => { throw new DOMException("timed out", "TimeoutError"); });
    vi.stubGlobal("fetch", fetchMock);
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const timeout = vi.spyOn(AbortSignal, "timeout");

    await expect(generateGeminiContent({ prompt: "architecture", temperature: 0, maxOutputTokens: 1800, timeoutMs: 25_000, maxAttempts: 1 }))
      .rejects.toMatchObject({ message: "Gemini request timed out.", retryable: true });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledWith(25_000);
    expect(warning).toHaveBeenCalledWith("Gemini transport request failed", { kind: "timeout", causeName: undefined, causeCode: undefined });
    expect(JSON.stringify(warning.mock.calls)).not.toContain("secret-must-not-be-logged");
  });

  it("distinguishes provider connection failures and logs only the safe socket error code", async () => {
    vi.stubEnv("GEMINI_API_KEY", "secret-must-not-be-logged"); vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    const cause = Object.assign(new Error("sensitive transport detail"), { code: "ENOTFOUND" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw Object.assign(new TypeError("fetch failed"), { cause }); }));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await expect(generateGeminiContent({ prompt: "architecture", temperature: 0, maxOutputTokens: 1800, maxAttempts: 1 }))
      .rejects.toMatchObject({ message: "Gemini provider was unreachable.", retryable: true });

    expect(warning).toHaveBeenCalledWith("Gemini transport request failed", { kind: "unreachable", causeName: "Error", causeCode: "ENOTFOUND" });
    expect(JSON.stringify(warning.mock.calls)).not.toContain("secret-must-not-be-logged");
    expect(JSON.stringify(warning.mock.calls)).not.toContain("sensitive transport detail");
  });

  it("rejects malformed generation responses", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key"); vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ candidates: [] }), { status: 200 })));
    await expect(generateGeminiContent({ prompt: "x", temperature: 0, maxOutputTokens: 10 })).rejects.toThrow("no content");
  });

  it("posts embedding requests through the centralized Gemini transport", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ embeddings: [] }), { status: 200 })));
    await embedGeminiContents({ model: "embedding-model", texts: [], taskType: "RETRIEVAL_QUERY", outputDimensionality: 768 });
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("https://generativelanguage.googleapis.com/v1beta/models/embedding-model:batchEmbedContents");
  });
});
