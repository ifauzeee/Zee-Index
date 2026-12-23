import {
  listFilesFromDrive,
  getFileDetailsFromDrive,
} from "@/lib/drive/fetchers";
import path from "path";
import { Readable } from "stream";
import {
  createLocalDownloadStream,
  getLocalFileDetails,
  listLocalFiles,
  openLocalDownload,
} from "./local";
import { getMimeType } from "./mime";
import { parseByteRange } from "./byte-range";
import { unsatisfiableRange, type ProviderDownload } from "./providers/types";
import { getActiveProvider, isProviderId } from "./providers";
import { ZeeFile, ListFilesResponse, ListFilesOptions } from "@/types/storage";
import { logger } from "@/lib/logger";

export async function listAllFiles(
  options: ListFilesOptions,
): Promise<ListFilesResponse> {
  const { folderId, pageToken, pageSize, useCache } = options;
  const provider = getActiveProvider();

  if (folderId === "virtual-root") {
    const driveRoot = process.env.NEXT_PUBLIC_ROOT_FOLDER_ID || "";
    const localEnabled =
      process.env.NEXT_PUBLIC_ENABLE_LOCAL_STORAGE === "true" &&
      !!process.env.LOCAL_STORAGE_PATH;

    const files: ZeeFile[] = [];

    if (driveRoot) {
      files.push({
        id: driveRoot,
        name: "Google Drive",
        mimeType: "application/vnd.google-apps.folder",
        isFolder: true,
        source: "google-drive",
        hasThumbnail: false,
        modifiedTime: new Date().toISOString(),
      });
    }

    if (provider) {
      files.push({
        id: provider.rootId,
        name: provider.rootName,
        mimeType: "application/vnd.google-apps.folder",
        isFolder: true,
        source: provider.source,
        hasThumbnail: false,
        modifiedTime: new Date().toISOString(),
      });
    }

    if (localEnabled) {
      files.push({
        id: "local-storage:",
        name: process.env.NEXT_PUBLIC_LOCAL_STORAGE_NAME || "Local Storage",
        mimeType: "application/vnd.google-apps.folder",
        isFolder: true,
        source: "local",
        hasThumbnail: false,
        modifiedTime: new Date().toISOString(),
      });
    }

    return { files, nextPageToken: null };
  }

  if (
    provider &&
    (folderId === provider.rootId || folderId.startsWith(provider.idPrefix))
  ) {
    const result = await provider.listFiles(folderId, { pageToken, pageSize });
    return { files: result.files, nextPageToken: result.nextPageToken };
  }

  if (folderId.startsWith("local-storage:")) {
    if (process.env.NEXT_PUBLIC_ENABLE_LOCAL_STORAGE !== "true") {
      return { files: [], nextPageToken: null };
    }
    const localPath = folderId.replace("local-storage:", "");
    return listLocalFiles(localPath);
  }

  const driveResult = await listFilesFromDrive(
    folderId,
    pageToken,
    pageSize || 50,
    useCache,
  );

  return {
    files: driveResult.files.map((file) => ({
      ...file,
      source: "google-drive" as const,
      isFolder: file.mimeType === "application/vnd.google-apps.folder",
    })),
    nextPageToken: driveResult.nextPageToken || null,
  };
}

export async function getAnyFileDetails(
  fileId: string,
): Promise<ZeeFile | null> {
  const provider = getActiveProvider();

  if (provider && isProviderId(fileId)) {
    const details = await provider.getFileDetails(fileId);
    if (details) return details;
  }

  if (fileId.startsWith("local-storage:")) {
    if (process.env.NEXT_PUBLIC_ENABLE_LOCAL_STORAGE !== "true") {
      return null;
    }
    return getLocalFileDetails(fileId.replace("local-storage:", ""));
  }

  const driveFile = await getFileDetailsFromDrive(fileId);
  if (!driveFile) return null;

  return {
    ...driveFile,
    source: "google-drive" as const,
    isFolder: driveFile.mimeType === "application/vnd.google-apps.folder",
  };
}

export async function getDownloadStream(
  fileId: string,
  range?: string | null,
): Promise<ProviderDownload | null> {
  const provider = getActiveProvider();
  if (provider && isProviderId(fileId)) {
    return provider.getDownload(fileId, range);
  }

  if (
    !fileId.startsWith("local-storage:") ||
    process.env.NEXT_PUBLIC_ENABLE_LOCAL_STORAGE !== "true"
  ) {
    return null;
  }

  const localPath = fileId.replace("local-storage:", "");
  let handle: Awaited<ReturnType<typeof openLocalDownload>> | undefined;
  try {
    handle = await openLocalDownload(localPath);
    const stats = await handle.stat();
    if (stats.isDirectory()) throw new Error("Cannot download a directory");

    const filename = path.basename(localPath);
    const part = parseByteRange(range, stats.size);
    if (part === "unsatisfiable") {
      await handle.close();
      return unsatisfiableRange(filename, stats.size);
    }

    const stream = Readable.toWeb(
      createLocalDownloadStream(handle, part),
    ) as ReadableStream<Uint8Array>;
    handle = undefined;

    return {
      stream,
      size: stats.size,
      mimeType: getMimeType(filename) || "application/octet-stream",
      filename,
      ...(part && {
        status: 206,
        contentRange: `bytes ${part.start}-${part.end}/${stats.size}`,
        contentLength: part.end - part.start + 1,
      }),
    };
  } catch (error) {
    await handle?.close().catch(() => undefined);
    logger.error(
      { err: error, fileId },
      "[Storage] Error creating download stream",
    );
    return null;
  }
}
