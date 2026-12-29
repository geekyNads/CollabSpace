import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { bullMqRedisOptions, observeBullMqRedis, redisUrl } from "../lib/redis.js";

export interface InvitationEmailJob {
  invitationId: string;
  email: string;
  workspaceName: string;
  token: string;
}

let queue: Queue<InvitationEmailJob> | null = null;
let connection: Redis | null = null;

function getQueue() {
  const url = redisUrl();
  if (!url || !process.env.SMTP_HOST) return null;
  if (!queue) {
    connection = new Redis(url, bullMqRedisOptions());
    observeBullMqRedis(connection, "Notification producer");
    queue = new Queue<InvitationEmailJob>("notifications", {
      connection,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 1_000 },
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 500 },
      },
    });
  }
  return queue;
}

export async function enqueueInvitationEmail(data: InvitationEmailJob) {
  const notifications = getQueue();
  if (!notifications) return false;
  await notifications.add("invitation-email", data, { jobId: `invitation-${data.invitationId}` });
  return true;
}

export async function closeNotificationQueue() {
  await queue?.close();
  if (connection) await connection.quit().catch(() => connection?.disconnect());
  queue = null;
  connection = null;
}
