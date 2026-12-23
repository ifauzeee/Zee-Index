import {
  createClient,
  type WebDAVClient,
  type FileStat,
  type ResponseDataDetailed,
} from "webdav";
import { Readable } from "stream";
import fs from "fs/promises";
import { createReadStream } from "fs";
import os from "os";
import path from "path";
import {
  UploadSessionError,
  unsatisfiableRange,
  type ProviderDownload,
  type StorageProvider,
} from "./types";
import { parseByteRange } from "../byte-range";
import { pickFreeName } from "../file-name";
import { getMimeType } from "../mime";
import { normalizePathId } from "../path-id";
import { logger } from "@/lib/logger";
import type { ZeeFile } from "@/types/storage";

// WebDAV has no chunked upload, so chunks wait on disk until the file is
// complete. Idle ones are removed when the next upload starts.
const STAGING_DIR = path.join(os.tmpdir(), "zee-index-webdav-uploads");
const UPLOAD_IDLE_MS = 15 * 60 * 1000;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;

const stagedFile = (token: string) => path.join(STAGING_DIR, token);

interface StagedUpload {
  parentId: string;
  fileName: string;
  mimeType?: string;
  received: number;
}

function unwrapDetailed<T>(result: T | ResponseDataDetailed<T>): T {
  if (
    result &&
    typeof result === "object" &&
    "data" in (result as Record<string, unknown>)
  ) {
    return (result as ResponseDataDetailed<T>).data;
  }
  return result as T;
}

export class WebDavStorageProvider implements StorageProvider {
  public readonly source = "webdav" as const;
  public readonly idPrefix = "webdav:";
  public readonly rootId = "webdav:";
  public readonly rootName: string;
  private readonly basePath: string;
  private readonly client: WebDAVClient;
  private readonly uploads = new Map<string, StagedUpload>();

  constructor() {
    const url = process.env.STORAGE_WEBDAV_URL?.replace(/\/$/, "") ?? "";
    const username = process.env.STORAGE_WEBDAV_USERNAME ?? "";
    const password = process.env.STORAGE_WEBDAV_PASSWORD ?? "";
    this.basePath = process.env.STORAGE_WEBDAV_BASEPATH || "/";
    this.rootName = process.env.STORAGE_WEBDAV_ROOT_NAME || "WebDAV";
    this.client = createClient(url, { username, password });
  }

  private toRemotePath(fileId: string): string {
    // Resolve `..` before joining, so an id cannot climb out of basePath on
    // the WebDAV server (Z2-07).
    const canonical = normalizePathId(
      fileId.startsWith(this.idPrefix) ? fileId : `${this.idPrefix}${fileId}`,
      this.idPrefix,
    );
    if (canonical === null) throw new Error("Invalid WebDAV path");
    const rel = canonical.slice(this.idPrefix.length);
    return `${this.basePath.replace(/\/$/, "")}/${rel}`.replace(/\/\//g, "/");
  }

  private toFileId(remotePath: string): string {
    const base = this.basePath.replace(/\/$/, "");
    let rel = remotePath;
    if (base && remotePath.startsWith(base)) {
      rel = remotePath.slice(base.length);
    }
    rel = rel.replace(/^\//, "");
    return `${this.idPrefix}${rel}`;
  }

  async listFiles(folderId: string): Promise<{
    files: ZeeFile[];
    nextPageToken: string | null;
  }> {
    const remotePath =
      folderId === this.rootId ? this.basePath : this.toRemotePath(folderId);
    const result = await this.client.getDirectoryContents(remotePath, {
      details: true,
      deep: false,
    });
    const items = unwrapDetailed<FileStat[]>(result);
    const files = items
      .filter((item) => item.basename !== "")
      .map((item) => this.toZeeFile(item));
    return { files, nextPageToken: null };
  }

  private toZeeFile(item: FileStat): ZeeFile {
    const isFolder = item.type === "directory";
    return {
      id: this.toFileId(item.filename),
      name: item.basename,
      mimeType: isFolder
        ? "application/vnd.google-apps.folder"
        : item.mime || getMimeType(item.basename) || "application/octet-stream",
      isFolder,
      source: this.source,
      size: item.size != null ? String(item.size) : undefined,
      modifiedTime: item.lastmod,
      hasThumbnail: false,
    };
  }

  async getFileDetails(fileId: string): Promise<ZeeFile | null> {
    const remotePath = this.toRemotePath(fileId);
    try {
      const statResult = await this.client.stat(remotePath, { details: true });
      const item = unwrapDetailed<FileStat>(statResult);
      return this.toZeeFile(item);
    } catch (error) {
      logger.error({ err: error, fileId }, "[WebDAV] stat failed");
      return null;
    }
  }

  async getDownload(
    fileId: string,
    range?: string | null,
  ): Promise<ProviderDownload | null> {
    const remotePath = this.toRemotePath(fileId);
    try {
      const statResult = await this.client.stat(remotePath, { details: true });
      const item = unwrapDetailed<FileStat>(statResult);
      const part = parseByteRange(range, item.size);
      if (part === "unsatisfiable") {
        return unsatisfiableRange(item.basename, item.size);
      }
      const nodeStream = this.client.createReadStream(
        remotePath,
        part ? { range: part } : undefined,
      );
      const webStream = Readable.toWeb(nodeStream);
      return {
        stream: webStream as ReadableStream<Uint8Array>,
        size: item.size,
        mimeType:
          item.mime || getMimeType(item.basename) || "application/octet-stream",
        filename: item.basename,
        ...(part && {
          status: 206,
          contentRange: `bytes ${part.start}-${part.end}/${item.size}`,
          contentLength: part.end - part.start + 1,
        }),
      };
    } catch (error) {
      logger.error({ err: error, fileId }, "[WebDAV] download failed");
      return null;
    }
  }

  async startUploadSession(
    parentId: string,
    fileName: string,
    mimeType?: string,
  ): Promise<string> {
    // Resolves `..` now, so a bad parent fails before any bytes are sent.
    if (parentId !== this.rootId) this.toRemotePath(parentId);
    await fs.mkdir(STAGING_DIR, { recursive: true, mode: 0o700 });
    await this.dropIdleUploads(Date.now());

    const token = crypto.randomUUID();
    await fs.writeFile(stagedFile(token), "");
    this.uploads.set(token, { parentId, fileName, mimeType, received: 0 });
    return token;
  }

  async appendUploadSession(
    sessionToken: string,
    chunk: ArrayBuffer,
    offset?: number,
  ): Promise<void> {
    const upload = this.uploads.get(sessionToken);
    if (!upload) {
      throw new UploadSessionError("Upload session not found or expired.", 404);
    }
    if (offset !== undefined && offset !== upload.received) {
      throw new UploadSessionError(
        "Chunk does not continue where the upload left off.",
        400,
      );
    }
    if (upload.received + chunk.byteLength > MAX_UPLOAD_BYTES) {
      await this.dropUpload(sessionToken);
      throw new UploadSessionError("File too large.", 413);
    }
    upload.received += chunk.byteLength;
    try {
      await fs.appendFile(stagedFile(sessionToken), Buffer.from(chunk));
    } catch (err) {
      await this.dropUpload(sessionToken);
      throw err;
    }
  }

  async finishUploadSession(
    sessionToken: string,
    chunk: ArrayBuffer,
    offset?: number,
  ): Promise<ZeeFile | null> {
    await this.appendUploadSession(sessionToken, chunk, offset);
    const upload = this.uploads.get(sessionToken)!;
    const parentRemote =
      upload.parentId === this.rootId
        ? this.basePath
        : this.toRemotePath(upload.parentId);
    const remoteFor = (name: string) =>
      `${parentRemote.replace(/\/$/, "")}/${name}`.replace(/\/\//g, "/");

    try {
      const name = await pickFreeName(upload.fileName, async (candidate) => {
        const remotePath = remoteFor(candidate);
        if (await this.client.exists(remotePath)) return false;
        const body = createReadStream(stagedFile(sessionToken));
        try {
          // The library sends no length for streams, and some servers store
          // an empty file when it is missing.
          return await this.client.putFileContents(remotePath, body, {
            overwrite: false,
            headers: { "Content-Length": String(upload.received) },
          });
        } finally {
          body.destroy();
        }
      });
      return {
        id: this.toFileId(remoteFor(name)),
        name,
        mimeType:
          upload.mimeType || getMimeType(name) || "application/octet-stream",
        isFolder: false,
        source: this.source,
        size: String(upload.received),
        modifiedTime: new Date().toISOString(),
        hasThumbnail: false,
      };
    } catch (error) {
      logger.error({ err: error }, "[WebDAV] upload failed");
      return null;
    } finally {
      await this.dropUpload(sessionToken);
    }
  }

  private async dropUpload(sessionToken: string): Promise<void> {
    this.uploads.delete(sessionToken);
    await fs.rm(stagedFile(sessionToken), { force: true });
  }

  /** Goes by the files on disk, so leftovers of a crash are removed too. */
  private async dropIdleUploads(now: number): Promise<void> {
    for (const token of await fs.readdir(STAGING_DIR)) {
      const stats = await fs.stat(stagedFile(token)).catch(() => null);
      if (stats && now - stats.mtimeMs > UPLOAD_IDLE_MS) {
        await this.dropUpload(token);
      }
    }
  }

  async deleteFile(fileId: string): Promise<boolean> {
    const remotePath = this.toRemotePath(fileId);
    try {
      await this.client.deleteFile(remotePath);
      return true;
    } catch (error) {
      logger.error({ err: error, remotePath }, "[WebDAV] delete failed");
      return false;
    }
  }
}
