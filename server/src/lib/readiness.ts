import { ensureRedisConnected, redisUrl } from "./redis.js";

export async function checkRedisReadiness(): Promise<"ok" | "unavailable" | "skipped"> {
  if (!redisUrl()) return "skipped";

  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      (async () => {
        const redis = await ensureRedisConnected();
        if (!redis) return "unavailable" as const;
        return (await redis.ping()) === "PONG"
          ? "ok" as const
          : "unavailable" as const;
      })(),
      new Promise<"unavailable">((resolve) => {
        timer = setTimeout(() => resolve("unavailable"), 2000);
      }),
    ]);
  } catch {
    return "unavailable";
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
