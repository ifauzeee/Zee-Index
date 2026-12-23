import { Prisma, type FileRequest } from "@prisma/client";
import { REDIS_KEYS } from "@/lib/constants";
import { db } from "@/lib/db";
import { kv } from "@/lib/kv";
import {
  parseAccessRequestRecord,
  parseFileRequestLink,
  type AccessRequestRecord,
  type FileRequestLink,
} from "@/lib/link-payloads";
import { logger } from "@/lib/logger";
import {
  parseManualDriveRecords,
  type ManualDriveRecord,
} from "@/lib/manual-drives";

/**
 * Manual drives, file requests, access requests, favorites, tags and pins
 * used to live only in Redis. Postgres now holds them. The first access copies
 * what an older version left in Redis, once for the whole deployment.
 */
const MOVED_MARKER = "redis-data-moved";
const MOVE_LOCK_ID = 182_053;
// Long enough to go back to the previous version, then Redis cleans up.
const OLD_KEY_TTL_SECONDS = 30 * 24 * 60 * 60;

const PINNED_KEY = "zee-index:pinned-folders";
const TAGS_PREFIX = "zee_tags:";
const FAVORITES_KEY = /^user:(.+):favorites$/;

let moved: Promise<void> | undefined;

/** The database, once the data from Redis is in it. Throws if it cannot be. */
export async function durableDb(): Promise<typeof db> {
  moved ??= moveFromRedis().catch((err: unknown) => {
    moved = undefined;
    throw err;
  });
  await moved;
  return db;
}

// Postgres cannot store NUL characters, and one would block the whole move.
const clean = (value: string) => value.replaceAll("\0", "");

async function moveFromRedis(): Promise<void> {
  // Without Redis there is nothing to copy, and it may be connected later.
  if (!process.env.REDIS_URL) return;
  const where = { key: MOVED_MARKER };
  if (await db.adminConfig.findUnique({ where })) return;

  const oldKeys = await db.$transaction(
    async (tx) => {
      // Other processes wait here and then find the marker. Without it, a late
      // copy could bring back something that was deleted in the meantime.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${MOVE_LOCK_ID})`;
      if (await tx.adminConfig.findUnique({ where })) return [];

      const drives = parseManualDriveRecords(
        await kv.get(REDIS_KEYS.MANUAL_DRIVES),
      );
      await tx.manualDrive.createMany({ data: drives, skipDuplicates: true });

      const now = Date.now();
      const requests = Object.values(
        (await kv.hgetall<Record<string, unknown>>(REDIS_KEYS.FILE_REQUESTS)) ??
          {},
      )
        .map(parseFileRequestLink)
        .filter((link): link is FileRequestLink => !!link)
        .filter((link) => link.expiresAt > now);
      await tx.fileRequest.createMany({
        data: requests.map((link) => ({
          token: link.token,
          folderId: link.folderId,
          folderName: clean(link.folderName),
          title: clean(link.title),
          createdAt: new Date(link.createdAt),
          expiresAt: new Date(link.expiresAt),
          createdBy: link.createdBy,
        })),
        skipDuplicates: true,
      });

      const access = (await kv.smembers(REDIS_KEYS.ACCESS_REQUESTS))
        .map(parseAccessRequestRecord)
        .filter((record): record is AccessRequestRecord => !!record)
        // The newest of repeated requests is the one that is kept.
        .sort((a, b) => b.timestamp - a.timestamp);
      await tx.accessRequest.createMany({
        data: access.map((record) => ({
          folderId: clean(record.folderId),
          email: record.email,
          folderName: record.folderName && clean(record.folderName),
          name: record.name && clean(record.name),
          createdAt: new Date(record.timestamp),
        })),
        skipDuplicates: true,
      });

      const favoriteKeys = await kv.scanKeys("user:*:favorites");
      for (const key of favoriteKeys) {
        const email = FAVORITES_KEY.exec(key)?.[1];
        if (!email) continue;
        const fileIds = (await kv.smembers(key)).filter(Boolean);
        await tx.favorite.createMany({
          data: fileIds.map((fileId) => ({ email, fileId })),
          skipDuplicates: true,
        });
      }

      const tagKeys = await kv.scanKeys(`${TAGS_PREFIX}*`);
      for (const key of tagKeys) {
        const fileId = key.slice(TAGS_PREFIX.length);
        await tx.fileTag.createMany({
          data: (await kv.smembers(key)).map((tag) => ({
            fileId,
            tag: clean(tag),
          })),
          skipDuplicates: true,
        });
      }

      const pins = (await kv.smembers(PINNED_KEY)).filter(Boolean);
      await tx.pinnedFolder.createMany({
        data: pins.map((folderId) => ({ folderId })),
        skipDuplicates: true,
      });

      await tx.adminConfig.create({
        data: { ...where, value: new Date().toISOString() },
      });
      logger.info(
        {
          drives: drives.length,
          fileRequests: requests.length,
          accessRequests: access.length,
          favoriteLists: favoriteKeys.length,
          taggedFiles: tagKeys.length,
          pins: pins.length,
        },
        "[DurableData] Copied the data in Redis to Postgres",
      );
      return [
        REDIS_KEYS.MANUAL_DRIVES,
        REDIS_KEYS.FILE_REQUESTS,
        REDIS_KEYS.ACCESS_REQUESTS,
        PINNED_KEY,
        ...favoriteKeys,
        ...tagKeys,
      ];
    },
    { maxWait: 10_000, timeout: 120_000 },
  );

  try {
    for (const key of oldKeys) await kv.expire(key, OLD_KEY_TTL_SECONDS);
  } catch (err) {
    logger.warn({ err }, "[DurableData] Could not expire the old Redis keys");
  }
}

export function isUniqueViolation(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
  );
}

export async function listManualDrives(): Promise<ManualDriveRecord[]> {
  return (await durableDb()).manualDrive.findMany({
    select: { id: true, name: true, isProtected: true },
    orderBy: { createdAt: "asc" },
  });
}

function toFileRequestLink(row: FileRequest): FileRequestLink {
  return {
    ...row,
    createdAt: row.createdAt.getTime(),
    expiresAt: row.expiresAt.getTime(),
    createdBy: row.createdBy ?? undefined,
    type: "file-request",
  };
}

export async function listFileRequests(): Promise<FileRequestLink[]> {
  const rows = await (
    await durableDb()
  ).fileRequest.findMany({ orderBy: { createdAt: "desc" } });
  return rows.map(toFileRequestLink);
}

export async function getFileRequest(
  token: string,
): Promise<FileRequestLink | null> {
  const row = await (
    await durableDb()
  ).fileRequest.findUnique({ where: { token } });
  return row && toFileRequestLink(row);
}
