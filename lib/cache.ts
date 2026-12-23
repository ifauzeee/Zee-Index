import { kv } from "@/lib/kv";
import { memoryCache } from "@/lib/memory-cache";
import { logger } from "@/lib/logger";
import { MEMORY_CACHE_KEYS, REDIS_KEYS } from "@/lib/constants";

const SEARCH_CACHE_VERSION_KEY = "search:cache-version";

/**
 * Version included in every search cache key. Bumping it makes all cached
 * results unreachable at once, without scanning and deleting every key.
 */
export async function getSearchCacheVersion(): Promise<number> {
  try {
    const version = await kv.get<number>(SEARCH_CACHE_VERSION_KEY);
    return typeof version === "number" && Number.isFinite(version)
      ? version
      : 0;
  } catch (error) {
    logger.warn({ err: error }, "[Cache] Failed to read search cache version");
    return 0;
  }
}

export async function invalidateSearchCache() {
  try {
    await kv.incr(SEARCH_CACHE_VERSION_KEY);
  } catch (error) {
    logger.error({ err: error }, "Gagal melakukan invalidasi cache pencarian");
  }
}

export async function invalidateFolderCache(folderId: string) {
  // Cheap O(1) invalidation: old search keys stay in Redis but expire via TTL.
  await invalidateSearchCache();

  try {
    const patterns = [
      // The key is `<prefix><credential hash>:<folder>:<page>`.
      `${REDIS_KEYS.FOLDER_CONTENT}*:${folderId}:*`,
      `zee-index:folder-path-v7:*`,
      `zee-index:folder-tree*`,
      // The id can also be a file, or a folder that was itself changed.
      `${REDIS_KEYS.FILE_DETAILS}*:${folderId}`,
    ];

    for (const pattern of patterns) {
      const keys = await kv.scanKeys(pattern);
      if (keys.length > 0) {
        await kv.del(...keys);
      }
    }

    const memoryPrefixes = [
      `drive:folder:${folderId}:`,
      `folder-path:${folderId}:`,
      `auth:protected:${folderId}`,
      `auth:access:${folderId}:`,
    ];
    for (const prefix of memoryPrefixes) {
      memoryCache.deleteByPrefix(prefix);
    }
    memoryCache.delete(`auth:protected:${folderId}`);
    memoryCache.delete(`${MEMORY_CACHE_KEYS.FILE_DETAILS}${folderId}`);

    logger.debug(`[Cache] Full invalidation for folder ${folderId}`);
  } catch (error) {
    logger.error(
      { err: error, folderId },
      `Gagal melakukan invalidasi cache untuk folder ${folderId}`,
    );
  }
}
