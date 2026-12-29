const API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models";

export class GeminiApiError extends Error {
  constructor(message: string, readonly status?: number, readonly retryable = false, readonly retryAfterMs = 0) {
    super(message);
    this.name = "GeminiApiError";
  }
}

function apiKey(override?: string) {
  const value = override?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!value) throw new GeminiApiError("Gemini is not configured: GEMINI_API_KEY is missing.");
  return value;
}

function transportError(error: unknown) {
  const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  const cause = error && typeof error === "object" && "cause" in error ? error.cause : undefined;
  const causeName = cause instanceof Error ? cause.name : undefined;
  const rawCode = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
  const causeCode = typeof rawCode === "string" && /^[A-Z0-9_]+$/.test(rawCode) ? rawCode : undefined;
  // Log only transport classification fields. Never log the request, headers, or API key.
  console.warn("Gemini transport request failed", { kind: timedOut ? "timeout" : "unreachable", causeName, causeCode });
  return new GeminiApiError(timedOut ? "Gemini request timed out." : "Gemini provider was unreachable.", undefined, true);
}

function retryAfterMs(response: Response) {
  const value = response.headers.get("retry-after");
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : 0;
}

export function geminiModel(keyOverride?: string) {
  apiKey(keyOverride);
  const model = process.env.GEMINI_MODEL?.trim();
  if (!model) throw new GeminiApiError("Gemini is not configured: GEMINI_MODEL is missing.");
  return model.replace(/^models\//, "");
}

async function post(model: string, method: string, body: unknown, timeoutMs: number, maxAttempts = 2, keyOverride?: string): Promise<unknown> {
  const key = apiKey(keyOverride);
  const attempts = Math.max(1, Math.floor(maxAttempts));
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetch(`${API_ROOT}/${encodeURIComponent(model)}:${method}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error",
      });
      if (response.status === 429) {
        throw new GeminiApiError("Gemini quota or rate limit was reached (HTTP 429).", 429, true, retryAfterMs(response));
      }
      if (!response.ok) {
        const retryable = response.status === 408 || response.status >= 500;
        if (retryable && attempt + 1 < attempts) continue;
        throw new GeminiApiError(`Gemini request failed (HTTP ${response.status}).`, response.status, retryable, retryAfterMs(response));
      }
      try { return await response.json() as unknown; }
      catch { throw new GeminiApiError("Gemini returned malformed JSON."); }
    } catch (error) {
      if (error instanceof GeminiApiError) throw error;
      if (attempt + 1 < attempts) continue;
      throw transportError(error);
    }
  }
  throw new GeminiApiError("Gemini request failed.", undefined, true);
}

export async function generateGeminiContent(input: { prompt: string; temperature: number; maxOutputTokens: number; timeoutMs?: number; maxAttempts?: number; apiKey?: string }): Promise<string> {
  const payload = await post(geminiModel(input.apiKey), "generateContent", {
    contents: [{ role: "user", parts: [{ text: input.prompt }] }],
    generationConfig: { temperature: input.temperature, maxOutputTokens: input.maxOutputTokens, responseMimeType: "application/json" },
  }, input.timeoutMs ?? 15_000, input.maxAttempts ?? 2, input.apiKey);
  const candidates = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }> })?.candidates;
  const text = candidates?.[0]?.content?.parts?.map((part) => typeof part.text === "string" ? part.text : "").join("") ?? "";
  if (!text) throw new GeminiApiError("Gemini returned no content.");
  return text;
}

export async function embedGeminiContents(input: { model: string; texts: string[]; taskType: string; outputDimensionality: number; timeoutMs?: number }): Promise<unknown> {
  return post(input.model.replace(/^models\//, ""), "batchEmbedContents", {
    requests: input.texts.map((text) => ({ model: `models/${input.model.replace(/^models\//, "")}`, content: { parts: [{ text }] }, taskType: input.taskType, outputDimensionality: input.outputDimensionality })),
  }, input.timeoutMs ?? 20_000);
}
