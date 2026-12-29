import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureRedisConnected, redisUrl } from "../../src/lib/redis.js";
import { checkRedisReadiness } from "../../src/lib/readiness.js";

vi.mock("../../src/lib/redis.js", () => ({
  redisUrl: vi.fn(),
  ensureRedisConnected: vi.fn(),
}));

describe("Redis readiness", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("skips intentionally unconfigured Redis", async () => {
    vi.mocked(redisUrl).mockReturnValue(null);

    expect(await checkRedisReadiness()).toBe("skipped");
    expect(ensureRedisConnected).not.toHaveBeenCalled();
  });

  it("reports healthy configured Redis", async () => {
    vi.mocked(redisUrl).mockReturnValue("redis://localhost:6379");

    const ping = vi.fn().mockResolvedValue("PONG");

    vi.mocked(ensureRedisConnected).mockResolvedValue(
      { ping } as unknown as NonNullable<Awaited<ReturnType<typeof ensureRedisConnected>>>
    );

    expect(await checkRedisReadiness()).toBe("ok");
    expect(ping).toHaveBeenCalledOnce();
  });

  it("reports an unavailable connection", async () => {
    vi.mocked(redisUrl).mockReturnValue("redis://localhost:6379");
    vi.mocked(ensureRedisConnected).mockResolvedValue(null);

    expect(await checkRedisReadiness()).toBe("unavailable");
  });

  it("does not expose connection errors", async () => {
    vi.mocked(redisUrl).mockReturnValue("redis://localhost:6379");
    vi.mocked(ensureRedisConnected).mockRejectedValue(
      new Error("Sensitive connection details")
    );

    expect(await checkRedisReadiness()).toBe("unavailable");
  });

  it("times out when Redis does not respond", async () => {
    vi.useFakeTimers();

    vi.mocked(redisUrl).mockReturnValue("redis://localhost:6379");
    vi.mocked(ensureRedisConnected).mockReturnValue(
      new Promise(() => {})
    );

    const result = checkRedisReadiness();

    await vi.advanceTimersByTimeAsync(2000);

    expect(await result).toBe("unavailable");
  });
});
