import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { checkRedisReadiness } from "../../src/lib/readiness.js";

vi.mock("../../src/lib/readiness.js", () => ({
  checkRedisReadiness: vi.fn(),
}));

describe("Health endpoints", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.resetAllMocks();
    vi.spyOn(prisma, "$queryRaw").mockResolvedValue([{ "?column?": 1 }]);
  });

  it.each([
    ["ok", 200, "ready"],
    ["skipped", 200, "ready"],
    ["unavailable", 503, "not_ready"],
  ] as const)("reports Redis %s correctly", async (redis, status, readiness) => {
    vi.mocked(checkRedisReadiness).mockResolvedValue(redis);

    const response = await request(app).get("/health/ready");

    expect(response.status).toBe(status);
    expect(response.body).toEqual({
      status: readiness,
      dependencies: { postgres: "ok", redis },
    });
  });

  it("reports PostgreSQL failure without exposing secrets", async () => {
    vi.mocked(prisma.$queryRaw).mockRejectedValue(
      new Error("Sensitive database connection details")
    );
    vi.mocked(checkRedisReadiness).mockResolvedValue("skipped");

    const response = await request(app).get("/health/ready");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: "not_ready",
      dependencies: {
        postgres: "unavailable",
        redis: "skipped",
      },
    });
  });

  it("keeps liveness independent of dependencies", async () => {
    const response = await request(app).get("/health/live");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(checkRedisReadiness).not.toHaveBeenCalled();
  });
});
