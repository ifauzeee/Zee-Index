import { randomUUID } from "crypto";
import { kv } from "@/lib/kv";
import { logger } from "@/lib/logger";
import { CRON_LOCK_TTL_S } from "@/lib/constants";

const HEARTBEAT_INTERVAL_MS = 30_000;

/** Advisory cross-instance cron lock. It fails open if the KV store is unreachable. */
export async function withCronLock<T>(
  key: string,
  handler: () => Promise<T>,
): Promise<{ ran: true; value: T } | { ran: false }> {
  const owner = randomUUID();
  let lockAcquired = false;

  try {
    lockAcquired = await kv.acquireLock(key, owner, CRON_LOCK_TTL_S);
    if (!lockAcquired) {
      logger.info({ key }, "[CronLock] Previous run still active, skipping");
      return { ran: false };
    }
  } catch (error) {
    logger.warn(
      { err: error, key },
      "[CronLock] Lock store unavailable, running unlocked",
    );
  }

  const heartbeat = lockAcquired
    ? setInterval(() => {
        void kv
          .renewLock(key, owner, CRON_LOCK_TTL_S)
          .then((renewed) => {
            if (!renewed)
              logger.warn({ key }, "[CronLock] Lock ownership lost");
          })
          .catch((error: unknown) => {
            logger.warn({ err: error, key }, "[CronLock] Failed to renew lock");
          });
      }, HEARTBEAT_INTERVAL_MS)
    : undefined;
  if (heartbeat && typeof heartbeat === "object" && "unref" in heartbeat) {
    heartbeat.unref();
  }

  try {
    return { ran: true, value: await handler() };
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (lockAcquired) {
      try {
        await kv.releaseLock(key, owner);
      } catch (error) {
        logger.warn({ err: error, key }, "[CronLock] Failed to release lock");
      }
    }
  }
}
