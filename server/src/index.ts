import dotenv from "dotenv";
dotenv.config();

import "dotenv/config";
import app, { allowedOrigins } from "./app.js";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { configureRealtimeAuth, setRealtimeServer } from "./realtime/server.js";
import { prisma } from "./db/prisma.js";
import { Redis } from "ioredis";
import { createAdapter } from "@socket.io/redis-adapter";
import { closeRedis, redisUrl } from "./lib/redis.js";
import { closeRepoAtlasQueue } from "./queues/repo-atlas.queue.js";
import { closeGithubEventsQueue } from "./queues/github-events.js";
import { closeNotificationQueue } from "./queues/notifications.js";
import { idempotentShutdown } from "./lib/idempotent-shutdown.js";

const PORT = process.env.PORT || 5000;
let adapterClients: Redis[] = [];

const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: allowedOrigins, methods: ["GET", "POST"] } });
setRealtimeServer(io);
configureRealtimeAuth(io);

async function start() {
  try {
    await prisma.$connect();
  } catch {
    console.error(
      "Could not connect to PostgreSQL. Check DATABASE_URL in server/.env (username, password, host, port, and database).",
    );
    process.exitCode = 1;
    return;
  }

  const url = redisUrl();
  if (url) {
    const pub = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: null, retryStrategy: (attempt) => Math.min(attempt * 500, 5000) });
    const sub = pub.duplicate();
    let redisConnectionErrorMessage = "";
    const captureRedisError = (error: Error) => { if (!redisConnectionErrorMessage) redisConnectionErrorMessage = error.message; };
    pub.on("error", captureRedisError);
    sub.on("error", captureRedisError);
    try {
      await Promise.all([pub.connect(), sub.connect()]);
      io.adapter(createAdapter(pub, sub));
      adapterClients = [pub, sub];
      console.log("Socket.IO Redis adapter enabled.");
    } catch (error) {
      await Promise.all([pub.quit().catch(() => pub.disconnect()), sub.quit().catch(() => sub.disconnect())]);
      const reason = redisConnectionErrorMessage || (error instanceof Error ? error.message : "connection failed");
      console.warn("Socket.IO Redis adapter unavailable; using single-instance delivery.", reason);
    }
  }

  // Bind to '::' for dual-stack (IPv4 + IPv6) so both http://localhost and http://[::1] resolve correctly.
  // Without this, Node defaults to 0.0.0.0 (IPv4 only), causing fetch failures in browsers that
  // resolve 'localhost' to ::1 (IPv6) first — which is the default on modern Windows.
  httpServer.listen(Number(PORT), "::", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

void start();

const shutdown = idempotentShutdown(async () => {
  await new Promise<void>((resolve, reject) => {
    io.close((error) => error ? reject(error) : resolve());
  });
  const results = await Promise.allSettled([
    closeRepoAtlasQueue(),
    closeGithubEventsQueue(),
    closeNotificationQueue(),
    ...adapterClients.map((client) => client.quit().catch(() => client.disconnect())),
    closeRedis(),
    prisma.$disconnect(),
  ]);
  const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failure) throw failure.reason;
});

function handleShutdown(signal: NodeJS.Signals) {
  console.info(`API received ${signal}; closing server connections.`);
  void shutdown().catch((error: unknown) => {
    console.error("API shutdown failed", error instanceof Error ? error.name : "UnknownError");
    process.exitCode = 1;
  });
}
process.once("SIGINT", handleShutdown);
process.once("SIGTERM", handleShutdown);
