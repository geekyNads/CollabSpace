import { describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { idempotentShutdown } from "../../src/lib/idempotent-shutdown.js";
import { bullMqRedisOptions } from "../../src/lib/redis.js";

describe("production worker startup", () => {
  it("exposes a dedicated compiled startup command for each worker entry point", async () => {
    const packageJson = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
    expect(packageJson.scripts).toMatchObject({
      start: "node dist/index.js",
      "start:repo-atlas-worker": "node dist/workers/repo-atlas.worker.js",
      "start:github-worker": "node dist/workers/github-events.worker.js",
      "start:recovery-worker": "node dist/workers/recovery.worker.js",
      "start:integration-worker": "node dist/workers/integration-sync.worker.js",
      "start:notification-worker": "node dist/workers/notification.worker.js",
    });
  });

  it("keeps the demo supervisor separate from the production API startup", async () => {
    const packageJson = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
    const supervisor = await readFile(new URL("../../scripts/run-web-and-workers.mjs", import.meta.url), "utf8");
    expect(packageJson.scripts.start).not.toContain("worker");
    expect(supervisor).toContain('"api", "dist/index.js"');
    expect(supervisor).toContain('"repo-atlas-worker", "dist/workers/repo-atlas.worker.js"');
  });

  it("runs concurrent shutdown signals through one cleanup operation", async () => {
    const cleanup = vi.fn(async () => {});
    const shutdown = idempotentShutdown(cleanup);
    await Promise.all([shutdown(), shutdown(), shutdown()]);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("keeps BullMQ Redis commands pending through reconnects with a bounded retry delay", () => {
    const options = bullMqRedisOptions();
    expect(options.maxRetriesPerRequest).toBeNull();
    expect(options.retryStrategy(1)).toBe(500);
    expect(options.retryStrategy(100)).toBe(5_000);
  });
});
