import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

const mockEnsureRedisConnected = vi.fn();

vi.mock("../../src/lib/redis.js", () => ({
  ensureRedisConnected: mockEnsureRedisConnected,
}));

type RateLimitFn = typeof import("../../src/middleware/rateLimit.js").rateLimit;
let rateLimit: RateLimitFn;

function hashPart(value: string) {
  return createHash("sha256").update(value).digest("hex").slice(0, 24);
}

function createMockReq(overrides: { ip?: string; remoteAddress?: string; email?: unknown } = {}): Request {
  return {
    ip: overrides.ip ?? "127.0.0.1",
    socket: { remoteAddress: overrides.remoteAddress },
    body: overrides.email !== undefined ? { email: overrides.email } : {},
  } as unknown as Request;
}

function createMockRes() {
  const headers = new Map<string, string>();
  const setHeader = vi.fn((name: string, value: string) => {
    headers.set(name, value);
  });
  const json = vi.fn();
  const status = vi.fn(() => res);
  const res = { setHeader, status, json } as unknown as Response;
  return { res, headers, setHeader, status, json };
}

function createNext(): NextFunction {
  return vi.fn();
}

const BASE_TIME = new Date("2026-01-01T00:00:00.000Z");

describe("rateLimit middleware", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
    vi.resetModules();
    vi.clearAllMocks();
    ({ rateLimit } = await import("../../src/middleware/rateLimit.js"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("allows requests on the Redis path and sets RateLimit-* headers without Retry-After", async () => {
    const evalMock = vi.fn().mockResolvedValue([1, 45_200]);
    mockEnsureRedisConnected.mockResolvedValue({ eval: evalMock });

    const middleware = rateLimit({ scope: "login", limit: 5, windowMs: 60_000 });
    const req = createMockReq({ ip: "198.51.100.10" });
    const { res, headers, status, json } = createMockRes();
    const next = createNext();

    await middleware(req, res, next);

    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(evalMock).toHaveBeenCalledWith(
      expect.stringContaining("INCR"),
      1,
      `collabspace:rate:login:ip:${hashPart("198.51.100.10")}`,
      "60000",
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
    expect(headers.get("RateLimit-Limit")).toBe("5");
    expect(headers.get("RateLimit-Remaining")).toBe("4");
    expect(headers.get("RateLimit-Reset")).toBe("46");
    expect(headers.has("Retry-After")).toBe(false);
  });

  it("enforces the current limit boundary on the Redis path (limit 5 returns 429 on the 5th request)", async () => {
    let count = 0;
    const evalMock = vi.fn(async () => {
      count += 1;
      return [count, 12_000];
    });
    mockEnsureRedisConnected.mockResolvedValue({ eval: evalMock });

    const middleware = rateLimit({ scope: "register", limit: 5 });

    for (let i = 1; i <= 4; i++) {
      const { res, headers, status, json } = createMockRes();
      const next = createNext();
      await middleware(createMockReq(), res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(status).not.toHaveBeenCalled();
      expect(json).not.toHaveBeenCalled();
      expect(headers.get("RateLimit-Limit")).toBe("5");
      expect(headers.get("RateLimit-Remaining")).toBe(String(5 - i));
      expect(headers.get("RateLimit-Reset")).toBe("12");
      expect(headers.has("Retry-After")).toBe(false);
    }

    const { res, headers, status, json } = createMockRes();
    const next = createNext();
    await middleware(createMockReq(), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(429);
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: "Too many requests. Please try again later.",
    });
    expect(headers.get("RateLimit-Limit")).toBe("5");
    expect(headers.get("RateLimit-Remaining")).toBe("0");
    expect(headers.get("RateLimit-Reset")).toBe("12");
    expect(headers.get("Retry-After")).toBe("12");
  });

  it("tracks both normalized IP and email keys and sets Retry-After using the longer TTL", async () => {
    const ipKey = `collabspace:rate:login:ip:${hashPart("203.0.113.5")}`;
    const emailKey = `collabspace:rate:login:identity:${hashPart("user@example.com")}`;

    const evalMock = vi.fn(async (_script: string, _numKeys: number, key: string) => {
      if (key === ipKey) return [1, 55_000];
      if (key === emailKey) return [5, 5_000];
      throw new Error(`Unexpected key: ${key}`);
    });
    mockEnsureRedisConnected.mockResolvedValue({ eval: evalMock });

    const middleware = rateLimit({ scope: "login", limit: 5, windowMs: 60_000 });
    const req = createMockReq({ ip: "203.0.113.5", email: "  User@Example.COM  " });
    const { res, headers, status, json } = createMockRes();
    const next = createNext();

    await middleware(req, res, next);

    expect(evalMock).toHaveBeenCalledTimes(2);
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(429);
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: "Too many requests. Please try again later.",
    });
    expect(headers.get("RateLimit-Limit")).toBe("5");
    expect(headers.get("RateLimit-Remaining")).toBe("0");
    expect(headers.get("RateLimit-Reset")).toBe("55");
    expect(headers.get("Retry-After")).toBe("55");
  });

  it("falls back to in-memory limiting when Redis is unavailable without warning", async () => {
    mockEnsureRedisConnected.mockResolvedValue(null);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const middleware = rateLimit({ scope: "login", limit: 5, windowMs: 60_000 });

    for (let i = 1; i <= 4; i++) {
      const { res, headers, status } = createMockRes();
      const next = createNext();
      await middleware(createMockReq({ ip: "10.0.0.1" }), res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(status).not.toHaveBeenCalled();
      expect(headers.get("RateLimit-Limit")).toBe("5");
      expect(headers.get("RateLimit-Remaining")).toBe(String(5 - i));
      expect(headers.get("RateLimit-Reset")).toBe("60");
      expect(headers.has("Retry-After")).toBe(false);
    }

    vi.advanceTimersByTime(20_000);

    const { res, headers, status, json } = createMockRes();
    const next = createNext();
    await middleware(createMockReq({ ip: "10.0.0.1" }), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(429);
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: "Too many requests. Please try again later.",
    });
    expect(headers.get("RateLimit-Limit")).toBe("5");
    expect(headers.get("RateLimit-Remaining")).toBe("0");
    expect(headers.get("RateLimit-Reset")).toBe("40");
    expect(headers.get("Retry-After")).toBe("40");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("falls back to in-memory limiting when Redis throws and logs a warning", async () => {
    const evalMock = vi.fn().mockRejectedValue(new Error("ECONNRESET"));
    mockEnsureRedisConnected.mockResolvedValue({ eval: evalMock });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const middleware = rateLimit({ scope: "register", limit: 5, windowMs: 60_000 });

    for (let i = 1; i <= 4; i++) {
      const { res, headers, status } = createMockRes();
      const next = createNext();
      await middleware(createMockReq({ ip: "10.0.0.2" }), res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(status).not.toHaveBeenCalled();
      expect(headers.get("RateLimit-Limit")).toBe("5");
      expect(headers.get("RateLimit-Remaining")).toBe(String(5 - i));
      expect(headers.get("RateLimit-Reset")).toBe("60");
      expect(headers.has("Retry-After")).toBe(false);
    }

    const { res, headers, status, json } = createMockRes();
    const next = createNext();
    await middleware(createMockReq({ ip: "10.0.0.2" }), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(429);
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: "Too many requests. Please try again later.",
    });
    expect(headers.get("RateLimit-Limit")).toBe("5");
    expect(headers.get("RateLimit-Remaining")).toBe("0");
    expect(headers.get("RateLimit-Reset")).toBe("60");
    expect(headers.get("Retry-After")).toBe("60");
    expect(warnSpy).toHaveBeenCalledWith(
      "Rate limit store failed; applying the process-local fallback limiter.",
    );
    expect(warnSpy).toHaveBeenCalledTimes(5);
  });

  it("uses the longer TTL for Retry-After on the fallback path when email hits the limit before IP", async () => {
    const evalMock = vi.fn().mockRejectedValue(new Error("Redis down"));
    mockEnsureRedisConnected.mockResolvedValue({ eval: evalMock });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const middleware = rateLimit({ scope: "login", limit: 3, windowMs: 60_000 });

    // First two requests consume email quota (count 2) from a different IP.
    for (let i = 0; i < 2; i++) {
      const { res } = createMockRes();
      await middleware(createMockReq({ ip: "10.0.0.10", email: "victim@example.com" }), res, createNext());
    }

    // Advance 50s so email entry only has 10s left.
    vi.advanceTimersByTime(50_000);

    // A fresh IP has a full 60s TTL; email hits count 3 and triggers 429.
    const { res, headers, status } = createMockRes();
    const next = createNext();
    await middleware(createMockReq({ ip: "10.0.0.11", email: "victim@example.com" }), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(429);
    expect(headers.get("RateLimit-Remaining")).toBe("0");
    expect(headers.get("RateLimit-Reset")).toBe("60");
    expect(headers.get("Retry-After")).toBe("60");
  });

  it("keeps separate fallback key namespaces between Redis unavailable and Redis throwing", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const middleware = rateLimit({ scope: "login", limit: 2, windowMs: 60_000 });

    // Redis unavailable stores under the unprefixed key.
    mockEnsureRedisConnected.mockResolvedValueOnce(null);
    const first = createMockRes();
    const nextFirst = createNext();
    await middleware(createMockReq({ ip: "10.0.0.50" }), first.res, nextFirst);
    expect(nextFirst).toHaveBeenCalledTimes(1);
    expect(first.headers.get("RateLimit-Remaining")).toBe("1");

    // Redis throwing stores under the "fallback:"-prefixed key, so it starts fresh at count 1.
    mockEnsureRedisConnected.mockResolvedValueOnce({
      eval: vi.fn().mockRejectedValue(new Error("boom")),
    });
    const second = createMockRes();
    const nextSecond = createNext();
    await middleware(createMockReq({ ip: "10.0.0.50" }), second.res, nextSecond);
    expect(nextSecond).toHaveBeenCalledTimes(1);
    expect(second.headers.get("RateLimit-Remaining")).toBe("1");
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("resets counters after window expiry and cleans up expired entries after 60s on Redis-unavailable fallback", async () => {
    mockEnsureRedisConnected.mockResolvedValue(null);
    const deleteSpy = vi.spyOn(Map.prototype, "delete");

    const middleware = rateLimit({ scope: "cleanup-null", limit: 2, windowMs: 10_000 });

    // First request triggers initial cleanup (now - 0 > 60_000) and hits 429 on second.
    const r1 = createMockRes();
    await middleware(createMockReq({ ip: "10.1.0.1" }), r1.res, createNext());
    expect(r1.headers.get("RateLimit-Remaining")).toBe("1");

    const r2 = createMockRes();
    await middleware(createMockReq({ ip: "10.1.0.1" }), r2.res, createNext());
    expect(r2.status).toHaveBeenCalledWith(429);

    // Second IP creates another entry that will expire too.
    const r3 = createMockRes();
    await middleware(createMockReq({ ip: "10.1.0.2" }), r3.res, createNext());
    expect(r3.headers.get("RateLimit-Remaining")).toBe("1");

    // Window expires (10s), but cleanup interval (60s) has not elapsed yet.
    vi.advanceTimersByTime(10_000);
    deleteSpy.mockClear();

    const r4 = createMockRes();
    const nextAfterWindow = createNext();
    await middleware(createMockReq({ ip: "10.1.0.1" }), r4.res, nextAfterWindow);
    expect(nextAfterWindow).toHaveBeenCalledTimes(1);
    expect(r4.headers.get("RateLimit-Remaining")).toBe("1");
    expect(r4.headers.get("RateLimit-Reset")).toBe("10");
    expect(deleteSpy).not.toHaveBeenCalled();

    // Advance past both windowMs and the 60s cleanup threshold.
    vi.advanceTimersByTime(60_001);
    deleteSpy.mockClear();

    const r5 = createMockRes();
    await middleware(createMockReq({ ip: "10.1.0.3" }), r5.res, createNext());
    expect(deleteSpy).toHaveBeenCalledWith(`collabspace:rate:cleanup-null:ip:${hashPart("10.1.0.1")}`);
    expect(deleteSpy).toHaveBeenCalledWith(`collabspace:rate:cleanup-null:ip:${hashPart("10.1.0.2")}`);
    expect(r5.headers.get("RateLimit-Remaining")).toBe("1");
  });

  it("cleans up expired entries after 60s on the Redis-throw fallback path", async () => {
    mockEnsureRedisConnected.mockResolvedValue({
      eval: vi.fn().mockRejectedValue(new Error("boom")),
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const deleteSpy = vi.spyOn(Map.prototype, "delete");

    const middleware = rateLimit({ scope: "cleanup-throw", limit: 2, windowMs: 10_000 });

    await middleware(createMockReq({ ip: "10.2.0.1" }), createMockRes().res, createNext());

    vi.advanceTimersByTime(60_001);
    deleteSpy.mockClear();

    const { res, headers } = createMockRes();
    await middleware(createMockReq({ ip: "10.2.0.2" }), res, createNext());
    expect(deleteSpy).toHaveBeenCalledWith(`fallback:collabspace:rate:cleanup-throw:ip:${hashPart("10.2.0.1")}`);
    expect(headers.get("RateLimit-Remaining")).toBe("1");
  });

  it("falls back to socket.remoteAddress when req.ip is missing and ignores blank emails", async () => {
    const evalMock = vi.fn().mockResolvedValue([1, 60_000]);
    mockEnsureRedisConnected.mockResolvedValue({ eval: evalMock });

    const middleware = rateLimit({ scope: "login", limit: 5 });
    const req = createMockReq({ ip: "", remoteAddress: "192.0.2.9", email: "   " });

    await middleware(req, createMockRes().res, createNext());

    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(evalMock).toHaveBeenCalledWith(
      expect.stringContaining("INCR"),
      1,
      `collabspace:rate:login:ip:${hashPart("192.0.2.9")}`,
      "60000",
    );
  });
});
