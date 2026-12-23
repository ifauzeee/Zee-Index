import { Dropbox, DropboxAuth } from "dropbox";
import {
  UploadSessionError,
  unsatisfiableRange,
  type ProviderDownload,
  type StorageProvider,
} from "./types";
import { getMimeType } from "../mime";
import { normalizePathId } from "../path-id";
import type { ZeeFile } from "@/types/storage";
import { logger } from "@/lib/logger";
import { posix } from "path";

const ID_PREFIX = "dropbox:";
const UPLOAD_SESSION_IDLE_MS = 15 * 60 * 1000;

function basename(path: string): string {
  return posix.basename(path);
}

export class DropboxStorageProvider implements StorageProvider {
  readonly idPrefix = ID_PREFIX;
  readonly rootId = ID_PREFIX;
  readonly rootName: string;
  readonly source = "dropbox" as const;

  private client: Dropbox;
  private auth: DropboxAuth;
  private basePath: string;

  constructor() {
    const accessToken = process.env.STORAGE_DROPBOX_ACCESS_TOKEN?.trim() || "";
    const refreshToken =
      process.env.STORAGE_DROPBOX_REFRESH_TOKEN?.trim() || "";
    const appKey = process.env.STORAGE_DROPBOX_APP_KEY?.trim() || "";
    const appSecret = process.env.STORAGE_DROPBOX_APP_SECRET?.trim() || "";
    this.basePath = process.env.STORAGE_DROPBOX_BASEPATH?.trim() || "";
    this.rootName = process.env.STORAGE_DROPBOX_ROOT_NAME?.trim() || "Dropbox";

    const auth = new DropboxAuth({
      accessToken,
      refreshToken: refreshToken || undefined,
      clientId: appKey || undefined,
      clientSecret: appSecret || undefined,
    });

    this.client = new Dropbox({ auth });
    this.auth = auth;
  }

  private toRemotePath(fileId: string): string {
    // Resolve `..` before joining, so an id cannot climb out of basePath.
    const canonical = normalizePathId(
      fileId.startsWith(ID_PREFIX) ? fileId : `${ID_PREFIX}${fileId}`,
      ID_PREFIX,
    );
    if (canonical === null) throw new Error("Invalid Dropbox path");
    const raw = canonical.slice(ID_PREFIX.length);

    if (!raw) return this.basePath || "";

    const base = this.basePath.replace(/\/$/, "");
    return base ? `${base}/${raw}`.replace(/\/\//g, "/") : `/${raw}`;
  }

  private toFileId(remotePath: string): string {
    const base = this.basePath.replace(/\/$/, "");
    let rel = remotePath;
    // Dropbox reports paths in lower case and ignores case itself.
    if (base && remotePath.toLowerCase().startsWith(base.toLowerCase())) {
      rel = remotePath.slice(base.length);
    }
    rel = rel.replace(/^\//, "");
    return `${ID_PREFIX}${rel}`;
  }

  private toZeeFile(entry: {
    ".tag"?: string;
    name?: string;
    path_lower?: string;
    path_display?: string;
    id?: string;
    size?: number;
    server_modified?: string;
    client_modified?: string;
    is_downloadable?: boolean;
  }): ZeeFile {
    const isFolder = entry[".tag"] === "folder";
    const name = entry.name || basename(entry.path_lower || "");
    const mimeType = isFolder
      ? "application/vnd.google-apps.folder"
      : getMimeType(name) || "application/octet-stream";

    return {
      id: this.toFileId(entry.path_lower || entry.path_display || ""),
      name,
      mimeType,
      isFolder,
      source: "dropbox",
      size: entry.size != null ? String(entry.size) : undefined,
      modifiedTime:
        entry.server_modified ||
        entry.client_modified ||
        new Date().toISOString(),
      hasThumbnail: mimeType.startsWith("image/"),
    };
  }

  async listFiles(
    folderId: string,
    opts?: { pageSize?: number; pageToken?: string | null },
  ): Promise<{ files: ZeeFile[]; nextPageToken: string | null }> {
    const remotePath =
      folderId === this.rootId
        ? this.basePath || ""
        : this.toRemotePath(folderId);

    try {
      let res;
      if (opts?.pageToken) {
        res = await this.client.filesListFolderContinue({
          cursor: opts.pageToken,
        });
      } else {
        res = await this.client.filesListFolder({
          path: remotePath || "",
          limit: opts?.pageSize || 100,
        });
      }

      const files = res.result.entries.map((entry) => this.toZeeFile(entry));
      return {
        files,
        nextPageToken: res.result.has_more ? (res.result.cursor ?? null) : null,
      };
    } catch (err) {
      logger.error({ err, folderId }, "[Dropbox] listFolder failed");
      throw err;
    }
  }

  async getFileDetails(fileId: string): Promise<ZeeFile | null> {
    const remotePath = this.toRemotePath(fileId);
    try {
      const res = await this.client.filesGetMetadata({
        path: remotePath,
        include_deleted: false,
      });
      return this.toZeeFile(res.result as Parameters<typeof this.toZeeFile>[0]);
    } catch (err) {
      logger.error({ err, fileId }, "[Dropbox] getMetadata failed");
      return null;
    }
  }

  async getDownload(
    fileId: string,
    range?: string | null,
  ): Promise<ProviderDownload | null> {
    const remotePath = this.toRemotePath(fileId);
    try {
      // Refreshes a token that is missing or expires within five minutes.
      await this.auth.checkAndRefreshAccessToken();
      const token = this.auth.getAccessToken();
      if (!token) {
        logger.error({ fileId }, "[Dropbox] no access token available");
        return null;
      }

      const linkRes = await fetch(
        "https://api.dropboxapi.com/2/files/get_temporary_link",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ path: remotePath }),
        },
      );
      if (!linkRes.ok) {
        logger.error(
          { status: linkRes.status, fileId },
          "[Dropbox] get_temporary_link failed",
        );
        return null;
      }

      const linkData = (await linkRes.json()) as {
        link?: string;
        metadata?: { name?: string; size?: number };
      };
      const link = linkData.link;
      if (!link) {
        logger.error({ fileId }, "[Dropbox] get_temporary_link: no link");
        return null;
      }

      const name = linkData.metadata?.name || basename(remotePath);
      const size = linkData.metadata?.size ?? 0;

      const headers: Record<string, string> = {
        "User-Agent": "Zee-Index-Streamer/1.0",
      };
      if (range) headers.Range = range;

      let upstream = await fetch(link, { headers, cache: "no-store" });
      if (upstream.status === 401 || upstream.status === 403) {
        // temp link expired or invalidated; fetch a fresh link and retry once
        const retryLinkRes = await fetch(
          "https://api.dropboxapi.com/2/files/get_temporary_link",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ path: remotePath }),
          },
        );
        if (retryLinkRes.ok) {
          const retryLinkData = (await retryLinkRes.json()) as {
            link?: string;
          };
          if (retryLinkData.link) {
            upstream = await fetch(retryLinkData.link, {
              headers: range ? { ...headers, Range: range } : headers,
              cache: "no-store",
            });
          }
        }
      }
      if (upstream.status === 416) return unsatisfiableRange(name, size);
      if (!upstream.ok) {
        logger.error(
          { status: upstream.status, fileId },
          "[Dropbox] download failed",
        );
        return null;
      }

      const contentRange = upstream.headers.get("Content-Range");
      const rawLength = upstream.headers.get("Content-Length");

      return {
        stream: upstream.body as unknown as ReadableStream<Uint8Array>,
        size,
        mimeType: getMimeType(name) || "application/octet-stream",
        filename: name,
        status: upstream.status,
        contentRange,
        contentLength: rawLength ? parseInt(rawLength, 10) : null,
      };
    } catch (err) {
      logger.error({ err, fileId }, "[Dropbox] download failed");
      return null;
    }
  }

  async deleteFile(fileId: string): Promise<boolean> {
    const remotePath = this.toRemotePath(fileId);
    try {
      await this.client.filesDeleteV2({ path: remotePath });
      return true;
    } catch (err) {
      logger.error({ err, remotePath }, "[Dropbox] delete failed");
      return false;
    }
  }

  async createFolder(
    parentId: string,
    folderName: string,
  ): Promise<ZeeFile | null> {
    const parentPath =
      parentId === this.rootId
        ? this.basePath || ""
        : this.toRemotePath(parentId);
    const remotePath = `${parentPath.replace(/\/$/, "")}/${folderName}`.replace(
      /\/\//g,
      "/",
    );

    try {
      const res = await this.client.filesCreateFolderV2({ path: remotePath });
      const entry = res.result.metadata as Parameters<typeof this.toZeeFile>[0];
      // create_folder_v2 returns FolderMetadataReference which may omit ".tag"
      return this.toZeeFile({ ...entry, ".tag": "folder" });
    } catch (err) {
      logger.error({ err, remotePath }, "[Dropbox] createFolder failed");
      return null;
    }
  }

  // shortcut: sessions live in this process and are lost on restart; move them
  // to the database once the app runs as more than one instance.
  private sessions = new Map<
    string,
    {
      sessionId: string;
      offset: number;
      remotePath: string;
      touchedAt: number;
    }
  >();

  /** Forget cancelled uploads; Dropbox expires its own side after 7 days. */
  private dropIdleSessions(now: number): void {
    for (const [token, session] of this.sessions) {
      if (now - session.touchedAt > UPLOAD_SESSION_IDLE_MS) {
        this.sessions.delete(token);
      }
    }
  }

  async startUploadSession(
    parentId: string,
    fileName: string,
  ): Promise<string> {
    this.dropIdleSessions(Date.now());
    const parentPath =
      parentId === this.rootId
        ? this.basePath || ""
        : this.toRemotePath(parentId);
    const remotePath = `${parentPath.replace(/\/$/, "")}/${fileName}`.replace(
      /\/\//g,
      "/",
    );

    try {
      const res = await this.client.filesUploadSessionStart({
        contents: new ArrayBuffer(0),
        close: false,
      });
      const token = crypto.randomUUID();
      this.sessions.set(token, {
        sessionId: res.result.session_id,
        offset: 0,
        remotePath,
        touchedAt: Date.now(),
      });
      return token;
    } catch (err) {
      logger.error({ err, remotePath }, "[Dropbox] startUploadSession failed");
      throw err;
    }
  }

  private sessionFor(sessionToken: string, offset: number | undefined) {
    const session = this.sessions.get(sessionToken);
    if (!session) {
      throw new UploadSessionError("Upload session not found or expired.", 404);
    }
    if (offset !== undefined && offset !== session.offset) {
      throw new UploadSessionError(
        "Chunk does not continue where the upload left off.",
        400,
      );
    }
    session.touchedAt = Date.now();
    return session;
  }

  async appendUploadSession(
    sessionToken: string,
    chunk: ArrayBuffer,
    offset?: number,
  ): Promise<void> {
    const session = this.sessionFor(sessionToken, offset);

    try {
      await this.client.filesUploadSessionAppendV2({
        cursor: {
          session_id: session.sessionId,
          offset: session.offset,
        },
        contents: chunk,
        close: false,
      });
      session.offset += chunk.byteLength;
    } catch (err) {
      logger.error(
        { err, sessionToken, offset: session.offset },
        "[Dropbox] appendUploadSession failed",
      );
      throw err;
    }
  }

  async finishUploadSession(
    sessionToken: string,
    chunk: ArrayBuffer,
    offset?: number,
  ): Promise<ZeeFile | null> {
    const session = this.sessionFor(sessionToken, offset);

    try {
      const res = await this.client.filesUploadSessionFinish({
        cursor: {
          session_id: session.sessionId,
          offset: session.offset,
        },
        contents: chunk,
        commit: {
          path: session.remotePath,
          mode: { ".tag": "add" },
          autorename: true,
        },
      });
      this.sessions.delete(sessionToken);

      const meta = res.result as Parameters<typeof this.toZeeFile>[0];
      return this.toZeeFile(meta);
    } catch (err) {
      logger.error(
        { err, sessionToken, remotePath: session.remotePath },
        "[Dropbox] finishUploadSession failed",
      );
      this.sessions.delete(sessionToken);
      return null;
    }
  }
}
