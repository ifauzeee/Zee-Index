import { kv } from "@/lib/kv";
import { memoryCache, CACHE_TTL } from "@/lib/memory-cache";
import { getAccessToken } from "./auth";
import { getRootFolderId } from "@/lib/config";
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

export async function listSharedDrives(): Promise<SharedDrive[]> {
  const accessToken = await getAccessToken();
  const url = `${GOOGLE_DRIVE_API_BASE_URL}/drives?pageSize=100`;

  const response = await fetchWithRetry(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!response.ok) {
    return [];
  }

  const data = await response.json();
  return data.drives || [];
}

export async function listSharedWithMeFolders(): Promise<DriveFile[]> {
  const accessToken = await getAccessToken();
  const url = `${GOOGLE_DRIVE_API_BASE_URL}/files`;
  const params = new URLSearchParams({
    q: `sharedWithMe = true and mimeType = '${MIME_TYPES.FOLDER}' and trashed = false`,
    fields: "files(id, name, mimeType, owners(displayName))",
    pageSize: "100",
  });

  const response = await fetchWithRetry(`${url}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!response.ok) {
    return [];
  }

  const data = await response.json();
  return data.files || [];
}

export async function getAllDescendantFolders(
  accessToken: string,
  rootFolderId: string,
): Promise<string[]> {
  const credHash = await getCredentialHash();
  const cacheKey = `${REDIS_KEYS.FOLDER_TREE}${credHash}:${rootFolderId}`;
  try {
    const cachedTree: string[] | null = await kv.get(cacheKey);
    if (cachedTree) {
      return cachedTree;
    }
  } catch (e) {
    logger.warn({ err: e }, "Failed to get folder tree from cache");
  }

  const allFolderIds = new Set<string>([rootFolderId]);
  const queue: [string, number][] = [[rootFolderId, 0]];
  const MAX_DEPTH = 10;

  while (queue.length > 0) {
    const [folderId, depth] = queue.shift()!;
    if (depth >= MAX_DEPTH || !isDriveId(folderId)) {
      continue;
    }

    let pageToken: string | null = null;
    do {
      const params = new URLSearchParams({
        q: `'${folderId}' in parents and mimeType='${MIME_TYPES.FOLDER}' and trashed=false`,
        fields: "nextPageToken, files(id)",
        pageSize: "1000",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
      });
      if (pageToken) params.set("pageToken", pageToken);

      try {
        const response = await fetchWithRetry(
          `${GOOGLE_DRIVE_API_BASE_URL}/files?${params.toString()}`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            cache: "no-store",
          },
        );
        if (!response.ok) {
          break;
        }

        const data: {
          files?: { id: string }[];
          nextPageToken?: string | null;
        } = await response.json();

        if (data.files) {
          for (const folder of data.files) {
            if (!allFolderIds.has(folder.id)) {
              allFolderIds.add(folder.id);
              queue.push([folder.id, depth + 1]);
            }
          }
        }
        pageToken = data.nextPageToken ?? null;
      } catch {
        pageToken = null;
      }
    } while (pageToken);
  }
  const folderArray = Array.from(allFolderIds);
  try {
    await kv.set(cacheKey, folderArray, { ex: REDIS_TTL.FOLDER_TREE });
  } catch (e) {
    logger.warn({ err: e }, "Failed to cache folder tree");
  }

  return folderArray;
}

export async function listFilesFromDrive(
  folderId: string,
  pageToken?: string | null,
  pageSize: number = 50,
  useCache: boolean = true,
) {
  assertDriveId(folderId);
  const credHash = await getCredentialHash();
  const cacheKey = `${REDIS_KEYS.FOLDER_CONTENT}${credHash}:${folderId}:${pageToken || "first"}`;
  const memoryCacheKey = `${MEMORY_CACHE_KEYS.FOLDER_CONTENT}${folderId}:${pageToken || "first"}`;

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

export async function getFileDetailsFromDrive(
  fileId: string,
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

  return memoryCache.getWithSWR(
    memoryCacheKey,
    fetcher,
    CACHE_TTL.FILE_DETAILS,
    CACHE_TTL.FILE_DETAILS / 2,
  );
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

  const driveFallback = locale === "id" ? "Drive Bersama" : "Shared Drive";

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

export async function searchFilesInFolder(
  accessToken: string,
  folderId: string,
  searchTerm: string,
  queryField: string,
  mimeQuery: string,
  dateQuery: string,
): Promise<DriveFile[]> {
  assertDriveId(folderId);
  const sanitizedSearchTerm = escapeDriveQueryValue(searchTerm);
  let driveQuery = "trashed=false";
  if (sanitizedSearchTerm) {
    driveQuery += ` and ${queryField} contains '${sanitizedSearchTerm}'`;
  }
  driveQuery += ` and '${folderId}' in parents`;
  driveQuery += mimeQuery;
  driveQuery += dateQuery;

  const params = new URLSearchParams({
    q: driveQuery,
    fields:
      "files(id, name, mimeType, size, modifiedTime, createdTime, webViewLink, thumbnailLink, hasThumbnail, parents)",
    pageSize: "1000",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });

  const response = await fetchWithRetry(
    `${GOOGLE_DRIVE_API_BASE_URL}/files?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    },
  );

  if (!response.ok) {
    return [];
  }

  const data = await response.json();
  return (data.files || []) as DriveFile[];
}

export async function listTrashedFiles() {
  const accessToken = await getAccessToken();
  const params = new URLSearchParams({
    q: "trashed=true",
    fields:
      "files(id, name, mimeType, size, modifiedTime, createdTime, webViewLink, thumbnailLink, hasThumbnail, parents, trashed)",
    pageSize: "100",
    orderBy: "modifiedTime desc",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });

  const response = await fetchWithRetry(
    `${GOOGLE_DRIVE_API_BASE_URL}/files?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    },
  );

  if (!response.ok) throw new Error("Failed to fetch trash");
  const data = await response.json();
  return (data.files || []).map((file: unknown) => {
    const driveFile = file as DriveFile;
    return {
      ...driveFile,
      isFolder: driveFile.mimeType === MIME_TYPES.FOLDER,
    };
  });
}

export async function listFileRevisions(
  fileId: string,
): Promise<DriveRevision[]> {
  assertDriveId(fileId);
  const accessToken = await getAccessToken();
  const response = await fetch(
    `${GOOGLE_DRIVE_API_BASE_URL}/files/${fileId}/revisions?fields=revisions(id,modifiedTime,keepForever,size,originalFilename,lastModifyingUser)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!response.ok) throw new Error("Failed to list revisions");
  const data = await response.json();
  return data.revisions || [];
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
