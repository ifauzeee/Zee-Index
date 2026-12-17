import fs from "fs/promises";
import type { FileHandle } from "fs/promises";
import path from "path";
import { createHash } from "crypto";
import { getMimeType } from "./mime";
import { buildDownloadUrl } from "@/lib/utils";
import { normalizePathId } from "./path-id";
import { ZeeFile, ListFilesResponse } from "@/types/storage";
import { logger } from "@/lib/logger";
import { FILE_REQUEST_MAX_BYTES } from "@/lib/constants";

const LOCAL_STORAGE_PATH = process.env.LOCAL_STORAGE_PATH || "storage";
export const LOCAL_ROOT = path.isAbsolute(LOCAL_STORAGE_PATH)
  ? LOCAL_STORAGE_PATH
  : path.resolve(process.cwd(), LOCAL_STORAGE_PATH);

export function isPathInsideLocalRoot(targetPath: string): boolean {
  const root = path.resolve(LOCAL_ROOT);
  const absoluteTarget = path.resolve(targetPath);
  const relativePath = path.relative(root, absoluteTarget);

  return (
    relativePath === "" ||
    (!relativePath.startsWith("..") && !path.isAbsolute(relativePath))
  );
}

const LOCAL_STORAGE_PREFIX = "local-storage:";

/**
 * Thrown when a chunk upload is rejected because of what the client sent
 * (a bad Content-Range, an invalid file name, or a path outside the local
 * root). The upload route answers 400 to these; anything else thrown by the
 * storage layer is a server-side failure and must surface as 500.
 */
export class LocalChunkRequestError extends Error {}

/**
 * Rewrite a local-storage id into a canonical form so `..` segments cannot be
 * used to reference a path outside the intended folder. Returns null when the
 * id escapes the local storage root or contains a NUL byte.
 */
export function normalizeLocalStorageId(id: string): string | null {
  return normalizePathId(id, LOCAL_STORAGE_PREFIX);
}

function resolveLocalTargetPath(filePath: string): string {
  const normalizedFilePath = filePath.startsWith("/")
    ? filePath.substring(1)
    : filePath;
  const absolutePath = path.resolve(LOCAL_ROOT, normalizedFilePath);

  if (!isPathInsideLocalRoot(absolutePath)) {
    throw new LocalChunkRequestError("Akses dilarang (Path traversal)");
  }

  return absolutePath;
}

function sanitizeLocalFileName(fileName: string): string {
  const trimmedName = fileName.trim();
  if (
    !trimmedName ||
    trimmedName === "." ||
    trimmedName === ".." ||
    trimmedName.includes("/") ||
    trimmedName.includes("\\")
  ) {
    throw new LocalChunkRequestError("Nama file tidak valid");
  }

  return trimmedName;
}

async function ensureLocalRoot() {
  try {
    await fs.access(LOCAL_ROOT);
  } catch {
    logger.debug(`[Storage] Creating local storage root: ${LOCAL_ROOT}`);
    await fs.mkdir(LOCAL_ROOT, { recursive: true });
  }

  const tempDir = path.join(LOCAL_ROOT, ".tmp", "uploads");
  try {
    await fs.access(tempDir);
  } catch {
    await fs.mkdir(tempDir, { recursive: true });
  }
}

export async function listLocalFiles(
  folderPath: string,
): Promise<ListFilesResponse> {
  await ensureLocalRoot();
  const absolutePath = resolveLocalTargetPath(folderPath);

  const allEntries = await fs.readdir(absolutePath, { withFileTypes: true });
  const entries = allEntries.filter((e) => !e.name.startsWith("."));

  const files: ZeeFile[] = await Promise.all(
    entries.map(async (entry) => {
      const filePath = path.join(absolutePath, entry.name);
      const stats = await fs.stat(filePath);
      const relativePath = path
        .relative(LOCAL_ROOT, filePath)
        .replace(/\\/g, "/");
      const entryMimeType =
        getMimeType(entry.name) || "application/octet-stream";
      const isFolder = entry.isDirectory();
      const isImage = entryMimeType.startsWith("image/");

      return {
        id: `local-storage:${relativePath}`,
        name: entry.name,
        mimeType: isFolder
          ? "application/vnd.google-apps.folder"
          : entryMimeType,
        size: String(stats.size),
        modifiedTime: stats.mtime.toISOString(),
        createdTime: stats.birthtime.toISOString(),
        isFolder,
        source: "local" as const,
        hasThumbnail: isImage,
        thumbnailLink: isImage
          ? buildDownloadUrl(`local-storage:${relativePath}`)
          : undefined,
        path: relativePath,
      };
    }),
  );

  return {
    files,
    nextPageToken: null,
  };
}

export async function getLocalFileDetails(
  filePath: string,
): Promise<ZeeFile | null> {
  await ensureLocalRoot();
  let absolutePath = "";

  try {
    absolutePath = resolveLocalTargetPath(filePath);
  } catch {
    logger.error(`[Storage] Path traversal attempt: ${filePath}`);
    return null;
  }

  try {
    const stats = await fs.stat(absolutePath);
    const isFolder = stats.isDirectory();
    const relativePath = path
      .relative(LOCAL_ROOT, absolutePath)
      .replace(/\\/g, "/");
    const mimeType = getMimeType(absolutePath) || "application/octet-stream";
    const isImage = mimeType.startsWith("image/");

    return {
      id: `local-storage:${relativePath}`,
      name: path.basename(absolutePath),
      mimeType: isFolder ? "application/vnd.google-apps.folder" : mimeType,
      size: String(stats.size),
      modifiedTime: stats.mtime.toISOString(),
      createdTime: stats.birthtime.toISOString(),
      isFolder,
      source: "local" as const,
      hasThumbnail: isImage,
      thumbnailLink: isImage
        ? buildDownloadUrl(`local-storage:${relativePath}`)
        : undefined,
      path: relativePath,
    };
  } catch {
    return null;
  }
}

export async function getLocalFilePath(filePath: string): Promise<string> {
  await ensureLocalRoot();
  return resolveLocalTargetPath(filePath);
}

export async function openLocalDownload(filePath: string): Promise<FileHandle> {
  await ensureLocalRoot();
  const targetPath = resolveLocalTargetPath(filePath);
  const handle = await fs.open(targetPath, "r");

  try {
    const [realRoot, openedStats, targetStats] = await Promise.all([
      fs.realpath(LOCAL_ROOT),
      handle.stat(),
      fs.stat(targetPath),
    ]);
    const [openedPath, targetPathReal] = await Promise.all([
      fs.realpath(path.join(realRoot, path.relative(LOCAL_ROOT, targetPath))),
      fs.realpath(targetPath),
    ]);
    const relativePath = path.relative(realRoot, openedPath);
    const openedIsCurrentTarget =
      openedStats.dev === targetStats.dev &&
      openedStats.ino === targetStats.ino;

    if (
      !openedIsCurrentTarget ||
      openedPath !== targetPathReal ||
      relativePath === "" ||
      relativePath.startsWith("..") ||
      path.isAbsolute(relativePath)
    ) {
      throw new LocalChunkRequestError("Akses dilarang (Path traversal)");
    }

    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export function createLocalDownloadStream(handle: FileHandle) {
  return handle.createReadStream({ autoClose: true });
}

/**
 * Temp file name for an in-flight upload. Hashed rather than derived from the
 * raw path so two concurrent uploads to different folders can never share a
 * buffer, and a `..` in the path cannot address anything outside `.tmp`.
 */
export function getLocalChunkTempKey(
  parentId: string,
  fileName: string,
): string {
  return createHash("sha256").update(`${parentId}/${fileName}`).digest("hex");
}

/**
 * Validate one resumable chunk against the bytes already stored. A retried
 * chunk with the same start is accepted (start <= bytes on disk), but a start
 * past the end would leave a gap that the final file cannot be assembled from.
 */
export function assertValidLocalChunkRange(
  start: number,
  end: number,
  total: number,
  currentTempSize: number,
  bodyLength: number,
): void {
  if (
    end < start ||
    end - start + 1 !== bodyLength ||
    end >= total ||
    total > FILE_REQUEST_MAX_BYTES ||
    start > currentTempSize
  ) {
    throw new LocalChunkRequestError("Content-Range tidak valid");
  }
}

export async function saveLocalChunk(
  uploadUrl: string,
  chunk: ArrayBuffer,
  contentRange: string,
) {
  const marker = "local-storage-upload://";
  const content = uploadUrl.replace(marker, "");
  const firstSlash = content.indexOf("/");
  const parentIdEncoded = content.substring(0, firstSlash);
  const fileNameEncoded = content.substring(firstSlash + 1);

  const parentId = decodeURIComponent(parentIdEncoded);
  const fileName = sanitizeLocalFileName(decodeURIComponent(fileNameEncoded));

  await ensureLocalRoot();

  const tempKey = getLocalChunkTempKey(parentId, fileName);
  const tempFilePath = path.join(
    LOCAL_ROOT,
    ".tmp",
    "uploads",
    `${tempKey}.partial`,
  );
  const finalFolderPath = await getLocalFilePath(
    parentId.replace("local-storage:", ""),
  );
  const finalFilePath = path.join(finalFolderPath, fileName);

  const rangeMatch = contentRange.match(/bytes (\d+)-(\d+)\/(\d+)/);
  if (!rangeMatch)
    throw new LocalChunkRequestError("Content-Range tidak valid");

  const start = parseInt(rangeMatch[1]);
  const end = parseInt(rangeMatch[2]);
  const total = parseInt(rangeMatch[3]);
  const buffer = Buffer.from(chunk);

  const currentTempSize = await fs
    .stat(tempFilePath)
    .then((stats) => stats.size)
    .catch(() => 0);

  assertValidLocalChunkRange(start, end, total, currentTempSize, buffer.length);

  // A retried chunk must carry the exact bytes already stored for its range,
  // otherwise a client that re-sends a range with different content silently
  // corrupts the final file. `start === 0` opens with "w" (truncate): that
  // restarts the whole upload, so there is nothing to compare against.
  if (start > 0 && start < currentTempSize) {
    const existing = await fs.readFile(tempFilePath);
    const overlapEnd = Math.min(end + 1, currentTempSize);
    for (let i = start; i < overlapEnd; i++) {
      if (existing[i] !== buffer[i - start]) {
        throw new LocalChunkRequestError("Content-Range tidak valid");
      }
    }
  }

  const handle = await fs.open(tempFilePath, start === 0 ? "w" : "r+");

  try {
    await handle.write(buffer, 0, buffer.length, start);
  } finally {
    await handle.close();
  }

  if (end + 1 >= total) {
    await fs.mkdir(path.dirname(finalFilePath), { recursive: true });

    // Never silently overwrite an existing destination: a duplicate-name
    // upload must fail rather than destroy the file already on disk.
    const finalExists = await fs
      .access(finalFilePath)
      .then(() => true)
      .catch(() => false);
    if (finalExists) {
      throw new LocalChunkRequestError("File dengan nama ini sudah ada");
    }

    await fs.rename(tempFilePath, finalFilePath);

    const stats = await fs.stat(finalFilePath);
    return {
      status: "completed",
      file: {
        id: `local-storage:${path
          .relative(LOCAL_ROOT, finalFilePath)
          .replace(/\\/g, "/")}`,
        name: fileName,
        size: String(stats.size),
        mimeType: getMimeType(fileName) || "application/octet-stream",
      },
    };
  }

  return { status: "partial" };
}

/**
 * Delete `.partial` temp files from aborted local uploads older than
 * `maxAgeMs`. Returns how many were removed. Safe to call periodically
 * (no crash on a missing dir), and never touches anything but the
 * `.tmp/uploads` staging area.
 */
export async function cleanupIdleLocalUploads(
  maxAgeMs: number,
  now: number = Date.now(),
): Promise<number> {
  const tempDir = path.join(LOCAL_ROOT, ".tmp", "uploads");
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(tempDir, { withFileTypes: true });
  } catch {
    return 0;
  }

  let removed = 0;
  await Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".partial"))
      .map(async (entry) => {
        const fullPath = path.join(tempDir, entry.name);
        try {
          const stats = await fs.stat(fullPath);
          if (now - stats.mtimeMs > maxAgeMs) {
            await fs.unlink(fullPath);
            removed += 1;
          }
        } catch {
          // File vanished or is unreadable: skip it.
        }
      }),
  );

  return removed;
}

export async function deleteLocalFile(filePath: string): Promise<void> {
  await ensureLocalRoot();
  const absolutePath = resolveLocalTargetPath(filePath);

  const stats = await fs.stat(absolutePath);
  if (stats.isDirectory()) {
    await fs.rm(absolutePath, { recursive: true, force: true });
  } else {
    await fs.unlink(absolutePath);
  }
}
