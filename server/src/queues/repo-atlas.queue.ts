import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { bullMqRedisOptions, observeBullMqRedis, redisUrl } from "../lib/redis.js";
import type { JobsOptions } from "bullmq";

export const REPO_ATLAS_QUEUE = "repo-atlas-analysis";
export const REPO_ATLAS_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: "exponential", delay: 3_000 },
  removeOnComplete: { age: 86_400, count: 1_000 },
  removeOnFail: { age: 7 * 86_400, count: 1_000 },
} satisfies JobsOptions;
let queue: Queue | null = null;
let connection: Redis | null = null;

export function getRepoAtlasQueue() {
  const url = redisUrl();
  if (!url) return null;
  if (!queue) {
    connection = new Redis(url, { ...bullMqRedisOptions(), lazyConnect: true, connectTimeout: 5_000 });
    observeBullMqRedis(connection, "RepoAtlas producer");
    queue = new Queue(REPO_ATLAS_QUEUE, { connection });
  }
  return queue;
}

export async function closeRepoAtlasQueue() {
  await queue?.close();
  if (connection) await connection.quit().catch(() => connection?.disconnect());
  queue = null;
  connection = null;
}
