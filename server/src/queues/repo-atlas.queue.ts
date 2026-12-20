import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { redisUrl } from "../lib/redis.js";

export const REPO_ATLAS_QUEUE = "repo-atlas-analysis";
let queue: Queue | null = null;
let connection: Redis | null = null;

export function getRepoAtlasQueue() {
  const url = redisUrl();
  if (!url) return null;
  if (!queue) {
    connection = new Redis(url, { maxRetriesPerRequest: null, lazyConnect: true });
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
