import { messagesFor } from "@/lib/messages";
import { kv } from "@/lib/kv";
import { memoryCache, CACHE_TTL } from "@/lib/memory-cache";
import { getAccessToken } from "./auth";
import { getRootFolderId } from "@/lib/config";
import { runLimited } from "./batch";
import { fetchWithRetry } from "./client";
import {
  DriveFile,
  DriveListResponse,
  DriveRevision,
  SharedDrive,
} from "./types";
import {
  GOOGLE_DRIVE_API_BASE_URL,
  REDIS_KEYS,
  REDIS_TTL,
  MEMORY_CACHE_KEYS,
  MIME_TYPES,
} from "@/lib/constants";
import { logger } from "@/lib/logger";
import { escapeDriveQueryValue } from "@/lib/drive/query";
import { assertDriveId, isDriveId } from "@/lib/drive/ids";
import {
  MANUAL_DRIVES_KEY,
  parseManualDriveRecords,
  parseManualDrivesFromEnv,
} from "@/lib/manual-drives";
import { getAppCredentials } from "@/lib/config";

async function getCredentialHash(): Promise<string> {
  const creds = await getAppCredentials();
  if (!creds || !creds.refreshToken) return "default";
  return creds.refreshToken.slice(-10);
}

/**
 * Fetches a Drive list and follows `nextPageToken`. `params.fields` must ask
 * for it. Returns null when Google refuses the request.
 */
async function listAllPages<T>(
  path: string,
  key: string,
  params: Record<string, string>,
  accessToken: string,
  maxPages = 50,
): Promise<T[] | null> {
  const items: T[] = [];
  const query = new URLSearchParams(params);
  for (let page = 0; page < maxPages; page++) {
    const response = await fetchWithRetry(
      `${GOOGLE_DRIVE_API_BASE_URL}/${path}?${query.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    if (!response.ok) return null;
    const data: Record<string, unknown> = await response.json();
    items.push(...((data[key] as T[] | undefined) ?? []));
    if (typeof data.nextPageToken !== "string") break;
    query.set("pageToken", data.nextPageToken);
  }
  return items;
}

export async function listSharedDrives(): Promise<SharedDrive[]> {
  const drives = await listAllPages<SharedDrive>(
    "drives",
    "drives",
    { pageSize: "100", fields: "nextPageToken, drives(id, name)" },
    await getAccessToken(),
  );
  return drives ?? [];
}

export async function listSharedWithMeFolders(): Promise<DriveFile[]> {
  const folders = await listAllPages<DriveFile>(
    "files",
    "files",
    {
      q: `sharedWithMe = true and mimeType = '${MIME_TYPES.FOLDER}' and trashed = false`,
      fields: "nextPageToken, files(id, name, mimeType, owners(displayName))",
      pageSize: "1000",
    },
    await getAccessToken(),
  );
  return folders ?? [];
}

const PARENTS_PER_QUERY = 50;
const PARALLEL_QUERIES = 10;

/**
 * Lists files that sit directly in any of `folderIds` and match `filter`,
 * asking about 50 folders per request. `complete` is false when some folders
 * could not be read.
 */
async function listChildrenOf(
  accessToken: string,
  folderIds: string[],
  filter: string,
  fields: string,
  maxPages?: number,
): Promise<{ files: DriveFile[]; complete: boolean }> {
  const queryBatch = async (
    ids: string[],
  ): Promise<{ files: DriveFile[]; complete: boolean }> => {
    const parents = ids.map((id) => `'${id}' in parents`).join(" or ");
    let files: DriveFile[] | null = null;
    try {
      files = await listAllPages<DriveFile>(
        "files",
        "files",
        {
          q: `(${parents}) and trashed=false${filter}`,
          fields: `nextPageToken, files(${fields})`,
          pageSize: "1000",
          supportsAllDrives: "true",
          includeItemsFromAllDrives: "true",
        },
        accessToken,
        maxPages,
      );
    } catch (err) {
      // Retries are used up: splitting would only add more requests.
      logger.warn({ err }, "[Drive] Listing a batch of folders failed");
      return { files: [], complete: false };
    }
    if (files) return { files, complete: true };
    if (ids.length === 1) return { files: [], complete: false };

    // One unreadable folder makes Google refuse the whole query.
    const half = Math.ceil(ids.length / 2);
    const first = await queryBatch(ids.slice(0, half));
    const second = await queryBatch(ids.slice(half));
    return {
      files: [...first.files, ...second.files],
      complete: first.complete && second.complete,
    };
  };

  const valid = folderIds.filter(isDriveId);
  const batches: string[][] = [];
  for (let i = 0; i < valid.length; i += PARENTS_PER_QUERY) {
    batches.push(valid.slice(i, i + PARENTS_PER_QUERY));
  }
  const results = await runLimited(batches, PARALLEL_QUERIES, queryBatch);
  return {
    files: results.flatMap((result) => result.files),
    complete: results.every((result) => result.complete),
  };
}

const MAX_TREE_DEPTH = 10;

/** The root and every folder below it. `complete` is false after an error. */
export async function getFolderTree(
  accessToken: string,
  rootFolderId: string,
): Promise<{ folderIds: string[]; complete: boolean }> {
  const credHash = await getCredentialHash();
  const cacheKey = `${REDIS_KEYS.FOLDER_TREE}${credHash}:${rootFolderId}`;
  try {
    const cachedTree: string[] | null = await kv.get(cacheKey);
    if (cachedTree) {
      return { folderIds: cachedTree, complete: true };
    }
  } catch (e) {
    logger.warn({ err: e }, "Failed to get folder tree from cache");
  }

  const seen = new Set<string>([rootFolderId]);
  let level = [rootFolderId];
  let complete = true;
  for (let depth = 0; depth < MAX_TREE_DEPTH && level.length > 0; depth++) {
    const children = await listChildrenOf(
      accessToken,
      level,
      ` and mimeType='${MIME_TYPES.FOLDER}'`,
      "id",
    );
    complete &&= children.complete;
    level = [];
    for (const { id } of children.files) {
      if (seen.has(id)) continue;
      seen.add(id);
      level.push(id);
    }
  }

  const folderIds = Array.from(seen);
  // Searches and access checks would miss folders for as long as it is cached.
  if (complete) {
    try {
      await kv.set(cacheKey, folderIds, { ex: REDIS_TTL.FOLDER_TREE });
    } catch (e) {
      logger.warn({ err: e }, "Failed to cache folder tree");
    }
  }

  return { folderIds, complete };
}

export async function getAllDescendantFolders(
  accessToken: string,
  rootFolderId: string,
): Promise<string[]> {
  return (await getFolderTree(accessToken, rootFolderId)).folderIds;
}

export async function listFilesFromDrive(
  folderId: string,
  pageToken?: string | null,
  pageSize: number = 50,
  useCache: boolean = true,
) {
  assertDriveId(folderId);
  const credHash = await getCredentialHash();
  const cacheKey = `${REDIS_KEYS.FOLDER_CONTENT}${credHash}:${folderId}:${pageSize}:${pageToken || "first"}`;
  const memoryCacheKey = `${MEMORY_CACHE_KEYS.FOLDER_CONTENT}${folderId}:${pageSize}:${pageToken || "first"}`;

  const fetcher = async () => {
    try {
      if (useCache) {
        const cached = await kv.get<{
          files: DriveFile[];
          nextPageToken: string | null;
        }>(cacheKey);
        if (cached) {
          return cached;
        }
      }
    } catch (e) {
      logger.warn({ err: e }, "Redis cache hit error in listFilesFromDrive");
    }

    const accessToken = await getAccessToken();
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed=false`,
      fields:
        "nextPageToken, files(id, name, mimeType, size, modifiedTime, createdTime, webViewLink, thumbnailLink, hasThumbnail, parents, trashed)",
      orderBy: "folder, name",
      pageSize: String(pageSize),
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) {
      params.append("pageToken", pageToken);
    }

    const response = await fetchWithRetry(
      `${GOOGLE_DRIVE_API_BASE_URL}/files?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(
        errorData.error?.message ||
          "Pastikan folder ID benar dan dapat diakses.",
      );
    }

    const data: DriveListResponse = await response.json();

    const processedFiles: DriveFile[] = (data.files || []).map((file) => ({
      ...file,
      isFolder: file.mimeType === MIME_TYPES.FOLDER,
    }));

    const result = {
      files: processedFiles,
      nextPageToken: data.nextPageToken || null,
    };

    const ttl =
      processedFiles.length === 0
        ? REDIS_TTL.FOLDER_CONTENT_EMPTY
        : REDIS_TTL.FOLDER_CONTENT;

    kv.set(cacheKey, result, { ex: ttl }).catch((e) =>
      logger.warn({ err: e }, "Failed to cache folder content to Redis"),
    );

    return result;
  };

  if (useCache) {
    return memoryCache.getWithSWR(
      memoryCacheKey,
      fetcher,
      CACHE_TTL.FOLDER_CONTENT,
      CACHE_TTL.FOLDER_CONTENT / 2,
    );
  }

  return fetcher();
}

/** Null when the file does not exist or, unless asked for, is in the trash. */
export async function getFileDetailsFromDrive(
  fileId: string,
  { includeTrashed = false }: { includeTrashed?: boolean } = {},
): Promise<DriveFile | null> {
  // Not a Drive id means not a Drive file; never put it in the URL.
  if (!isDriveId(fileId)) return null;
  const credHash = await getCredentialHash();
  const cacheKey = `${REDIS_KEYS.FILE_DETAILS}${credHash}:${fileId}`;
  const memoryCacheKey = `${MEMORY_CACHE_KEYS.FILE_DETAILS}${fileId}`;

  const fetcher = async () => {
    try {
      const cachedDetails = await kv.get<DriveFile>(cacheKey);
      if (cachedDetails) {
        return cachedDetails;
      }
    } catch (e) {
      logger.warn(
        { err: e, fileId },
        "Failed to get file details cache from Redis",
      );
    }

    const accessToken = await getAccessToken();
    const driveUrl = `${GOOGLE_DRIVE_API_BASE_URL}/files/${fileId}`;
    const params = new URLSearchParams({
      fields:
        "id, name, mimeType, size, modifiedTime, createdTime, webViewLink, webContentLink, thumbnailLink, hasThumbnail, parents, owners(displayName), lastModifyingUser(displayName), md5Checksum, imageMediaMetadata(width, height), videoMediaMetadata(width, height, durationMillis), trashed",
      supportsAllDrives: "true",
    });

    const response = await fetchWithRetry(`${driveUrl}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as DriveFile;
    const fileDetails = {
      ...data,
      isFolder: data.mimeType === MIME_TYPES.FOLDER,
    };

    try {
      await kv.set(cacheKey, fileDetails, { ex: REDIS_TTL.FILE_DETAILS });
    } catch (e) {
      logger.warn({ err: e, fileId }, "Failed to cache file details to Redis");
    }

    return fileDetails;
  };

  const details = await memoryCache.getWithSWR(
    memoryCacheKey,
    fetcher,
    CACHE_TTL.FILE_DETAILS,
    CACHE_TTL.FILE_DETAILS / 2,
  );
  // Deleted files go to the trash, where Google still serves them by id.
  return details?.trashed && !includeTrashed ? null : details;
}

export async function getFolderPath(
  folderId: string,
  locale: string = "en",
): Promise<{ id: string; name: string }[]> {
  if (!isDriveId(folderId)) return [];
  const credHash = await getCredentialHash();
  const cacheKey = `${REDIS_KEYS.FOLDER_PATH}${credHash}:${folderId}:${locale}`;
  try {
    const cachedPath: { id: string; name: string }[] | null =
      await kv.get(cacheKey);
    if (cachedPath) {
      return cachedPath;
    }
  } catch (e) {
    logger.warn({ err: e }, "Failed to get folder path cache");
  }

  const accessToken = await getAccessToken();
  const path: { id: string; name: string }[] = [];
  let currentId = folderId;
  const rootId = await getRootFolderId();
  const rootName = "Google Drive";

  const dbDrives = parseManualDriveRecords(await kv.get(MANUAL_DRIVES_KEY));
  const envDrives = parseManualDrivesFromEnv(
    process.env.NEXT_PUBLIC_MANUAL_DRIVES,
  );

  const shortcutMap = new Map<string, string>();
  if (rootId) shortcutMap.set(rootId, rootName);
  envDrives.forEach((d) => {
    if (d.id?.trim()) shortcutMap.set(d.id.trim(), d.name || "");
  });
  dbDrives.forEach((d) => {
    if (d && d.id) shortcutMap.set(d.id.trim(), d.name || "");
  });

  const driveFallback = messagesFor(locale).FolderPath.sharedDrive;

  // An incomplete walk (Drive error mid-way) must not be cached: callers use
  // the topmost node to decide whether the folder is inside an allowed root.
  let complete = true;
  let iterations = 0;
  while (currentId && iterations < 20) {
    iterations++;

    if (shortcutMap.has(currentId)) {
      const driveUrl = `${GOOGLE_DRIVE_API_BASE_URL}/files/${currentId}?fields=id,name&supportsAllDrives=true`;
      try {
        const response = await fetchWithRetry(driveUrl, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        });

        if (response.ok) {
          const data = await response.json();
          const displayName = shortcutMap.get(currentId) || data.name;
          path.unshift({ id: data.id, name: displayName });
        } else {
          path.unshift({
            id: currentId,
            name: shortcutMap.get(currentId) || driveFallback,
          });
        }
      } catch {
        path.unshift({
          id: currentId,
          name: shortcutMap.get(currentId) || driveFallback,
        });
      }
      break;
    }

    const driveUrl = `${GOOGLE_DRIVE_API_BASE_URL}/files/${currentId}`;
    const params = new URLSearchParams({
      fields: "id, name, parents",
      supportsAllDrives: "true",
    });

    try {
      const response = await fetchWithRetry(
        `${driveUrl}?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        },
      );

      if (!response.ok) {
        complete = false;
        break;
      }

      const data: { id: string; name: string; parents?: string[] } =
        await response.json();

      path.unshift({ id: data.id, name: data.name });

      if (data.parents && data.parents.length > 0) {
        currentId = data.parents[0];
      } else {
        break;
      }
    } catch (e) {
      logger.error({ err: e }, "Error fetching folder path segment");
      complete = false;
      break;
    }
  }

  if (complete) {
    try {
      await kv.set(cacheKey, path, { ex: REDIS_TTL.FOLDER_PATH });
    } catch (e) {
      logger.warn({ err: e }, "Failed to cache folder path");
    }
  }

  return path;
}

// shortcut: at most 3000 matches per 50 folders, raise when searches need more
const MAX_SEARCH_PAGES = 3;

export async function searchFilesInFolders(
  accessToken: string,
  folderIds: string[],
  searchTerm: string,
  queryField: string,
  mimeQuery: string,
  dateQuery: string,
): Promise<{ files: DriveFile[]; complete: boolean }> {
  const term = escapeDriveQueryValue(searchTerm);
  return listChildrenOf(
    accessToken,
    folderIds,
    `${term ? ` and ${queryField} contains '${term}'` : ""}${mimeQuery}${dateQuery}`,
    "id, name, mimeType, size, modifiedTime, createdTime, webViewLink, thumbnailLink, hasThumbnail, parents",
    MAX_SEARCH_PAGES,
  );
}

/** Trashed items whose folder is inside one of `rootIds` (all when empty). */
export async function listTrashedFiles(
  rootIds: Iterable<string>,
): Promise<DriveFile[]> {
  const accessToken = await getAccessToken();
  const files = await listAllPages<DriveFile>(
    "files",
    "files",
    {
      q: "trashed=true",
      fields:
        "nextPageToken, files(id, name, mimeType, size, modifiedTime, createdTime, webViewLink, thumbnailLink, hasThumbnail, parents, trashed)",
      pageSize: "1000",
      orderBy: "modifiedTime desc",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    },
    accessToken,
  );
  if (!files) throw new Error("Failed to fetch trash");

  const folders = new Set<string>();
  for (const rootId of rootIds) {
    for (const id of await getAllDescendantFolders(accessToken, rootId)) {
      folders.add(id);
    }
  }

  return files
    .filter(
      (file) =>
        folders.size === 0 || file.parents?.some((id) => folders.has(id)),
    )
    .map((file) => ({
      ...file,
      isFolder: file.mimeType === MIME_TYPES.FOLDER,
    }));
}

export async function listFileRevisions(
  fileId: string,
): Promise<DriveRevision[]> {
  assertDriveId(fileId);
  const revisions = await listAllPages<DriveRevision>(
    `files/${fileId}/revisions`,
    "revisions",
    {
      fields:
        "nextPageToken, revisions(id,modifiedTime,keepForever,size,originalFilename,lastModifyingUser)",
      pageSize: "1000",
    },
    await getAccessToken(),
  );
  if (!revisions) throw new Error("Failed to list revisions");
  return revisions;
}

export async function fetchMetadata(
  fileId: string,
  accessToken: string,
): Promise<DriveFile | null> {
  const cleanId = fileId.split("&")[0].split("?")[0].trim();
  if (!isDriveId(cleanId)) return null;
  const response = await fetchWithRetry(
    `${GOOGLE_DRIVE_API_BASE_URL}/files/${cleanId}?fields=id,name,mimeType,parents,trashed,shortcutDetails&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    },
  );

  if (!response.ok) {
    if (response.status === 404) return null;
    throw new Error("Failed to fetch metadata");
  }

  return response.json();
}
