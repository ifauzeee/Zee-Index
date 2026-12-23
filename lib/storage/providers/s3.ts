import {
  S3Client,
  ListObjectsV2Command,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
} from "@aws-sdk/client-s3";
import { getMimeType } from "../mime";
import { pickFreeName } from "../file-name";
import {
  UploadSessionError,
  unsatisfiableRange,
  type ProviderDownload,
  type ProviderListResult,
  type StorageProvider,
} from "./types";
import type { ZeeFile } from "@/types/storage";
import { logger } from "@/lib/logger";
import { posix } from "path";

const ID_PREFIX = "s3:";

// S3 rejects multipart parts under 5 MiB except the last one, and the browser
// sends 2 MiB chunks, so chunks are gathered into parts of at least this size.
// That bounds memory per upload to about one part instead of the whole file.
const MULTIPART_PART_BYTES = 8 * 1024 * 1024;
const UPLOAD_SESSION_IDLE_MS = 15 * 60 * 1000;

interface MultipartUpload {
  key: string;
  uploadId: string;
  parentId: string;
  fileName: string;
  mimeType: string;
  received: number;
  pending: Buffer[];
  pendingBytes: number;
  parts: { PartNumber: number; ETag: string }[];
  touchedAt: number;
}

function basename(key: string): string {
  return posix.basename(key);
}

export class S3StorageProvider implements StorageProvider {
  readonly idPrefix = ID_PREFIX;
  readonly rootId = ID_PREFIX;
  readonly rootName: string;
  readonly source = "s3" as const;

  private client: S3Client;
  private bucket: string;
  // Single-process, like the Dropbox sessions: an upload must finish on the
  // instance that started it. Idle ones are aborted so S3 drops their parts.
  private uploads = new Map<string, MultipartUpload>();

  constructor() {
    const endpoint = process.env.STORAGE_S3_ENDPOINT?.trim() || undefined;
    const region = process.env.STORAGE_S3_REGION?.trim() || "us-east-1";
    const accessKeyId = process.env.STORAGE_S3_ACCESS_KEY_ID?.trim();
    const secretAccessKey = process.env.STORAGE_S3_SECRET_ACCESS_KEY?.trim();
    const forcePathStyle =
      (process.env.STORAGE_S3_FORCE_PATH_STYLE ?? "true").trim() !== "false";

    this.bucket = process.env.STORAGE_S3_BUCKET?.trim() || "";
    this.rootName = process.env.STORAGE_S3_ROOT_NAME?.trim() || "S3 Storage";

    this.client = new S3Client({
      region,
      endpoint,
      forcePathStyle,
      credentials:
        accessKeyId && secretAccessKey
          ? { accessKeyId, secretAccessKey }
          : undefined,
    });
  }

  private toKey(folderId: string): string {
    const raw = folderId.startsWith(ID_PREFIX)
      ? folderId.slice(ID_PREFIX.length)
      : folderId;
    if (!raw) return "";
    return raw.endsWith("/") ? raw : `${raw}/`;
  }

  async listFiles(
    folderId: string,
    opts?: { pageSize?: number; pageToken?: string | null },
  ): Promise<ProviderListResult> {
    const prefix = this.toKey(folderId);
    const command = new ListObjectsV2Command({
      Bucket: this.bucket,
      Prefix: prefix,
      Delimiter: "/",
      MaxKeys: opts?.pageSize || 100,
      ContinuationToken: opts?.pageToken || undefined,
    });

    const res = await this.client.send(command);
    const files: ZeeFile[] = [];

    for (const cp of res.CommonPrefixes || []) {
      const key = cp.Prefix || "";
      files.push({
        id: `${ID_PREFIX}${key}`,
        name: basename(key),
        mimeType: "application/vnd.google-apps.folder",
        modifiedTime: new Date().toISOString(),
        isFolder: true,
        source: "s3",
        hasThumbnail: false,
        parents: [folderId],
      });
    }

    for (const obj of res.Contents || []) {
      if (!obj.Key || obj.Key === prefix) continue;
      const key = obj.Key;
      const mimeType = getMimeType(key) || "application/octet-stream";
      files.push({
        id: `${ID_PREFIX}${key}`,
        name: basename(key),
        mimeType,
        size: obj.Size != null ? String(obj.Size) : undefined,
        modifiedTime: (obj.LastModified || new Date()).toISOString(),
        isFolder: false,
        source: "s3",
        hasThumbnail: mimeType.startsWith("image/"),
        parents: [folderId],
      });
    }

    return {
      files,
      nextPageToken: res.NextContinuationToken || null,
    };
  }

  async getFileDetails(fileId: string): Promise<ZeeFile | null> {
    const key = fileId.startsWith(ID_PREFIX)
      ? fileId.slice(ID_PREFIX.length)
      : fileId;
    if (!key) return null;
    try {
      if (key.endsWith("/")) return await this.getFolderDetails(key);
      const res = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      const mimeType =
        res.ContentType || getMimeType(key) || "application/octet-stream";
      return {
        id: fileId,
        name: basename(key),
        mimeType,
        size: res.ContentLength != null ? String(res.ContentLength) : undefined,
        modifiedTime: (res.LastModified || new Date()).toISOString(),
        isFolder: false,
        source: "s3",
        hasThumbnail: mimeType.startsWith("image/"),
      };
    } catch (err) {
      logger.error({ err, key }, "S3 head failed");
      return null;
    }
  }

  /** Folders are only key prefixes: one exists when some key starts with it. */
  private async getFolderDetails(prefix: string): Promise<ZeeFile | null> {
    const res = await this.client.send(
      new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: prefix,
        MaxKeys: 1,
      }),
    );
    const first = res.Contents?.[0];
    if (!first) return null;
    return {
      id: `${ID_PREFIX}${prefix}`,
      name: basename(prefix),
      mimeType: "application/vnd.google-apps.folder",
      modifiedTime: (first.LastModified || new Date()).toISOString(),
      isFolder: true,
      source: "s3",
      hasThumbnail: false,
    };
  }

  async getDownload(
    fileId: string,
    range?: string | null,
  ): Promise<ProviderDownload | null> {
    const key = fileId.startsWith(ID_PREFIX)
      ? fileId.slice(ID_PREFIX.length)
      : fileId;
    if (!key) return null;
    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Range: range || undefined,
        }),
      );
      const body = res.Body;
      if (!body) return null;
      return {
        stream: body.transformToWebStream(),
        size: Number(res.ContentRange?.split("/")[1]) || res.ContentLength || 0,
        mimeType:
          res.ContentType || getMimeType(key) || "application/octet-stream",
        filename: basename(key),
        status: res.ContentRange ? 206 : 200,
        contentRange: res.ContentRange,
        contentLength: res.ContentLength,
      };
    } catch (err) {
      if (err instanceof Error && err.name === "InvalidRange") {
        return unsatisfiableRange(basename(key));
      }
      logger.error({ err, key }, "S3 download failed");
      return null;
    }
  }

  private objectKey(parentId: string, fileName: string): string {
    const parentKey = this.toKey(parentId).replace(/\/$/, "");
    return parentKey ? `${parentKey}/${fileName}` : fileName;
  }

  private async isKeyFree(key: string): Promise<boolean> {
    for (const upload of this.uploads.values()) {
      if (upload.key === key) return false;
    }
    // The key itself sorts first among the keys that start with it.
    const res = await this.client.send(
      new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: key,
        MaxKeys: 1,
      }),
    );
    return res.Contents?.[0]?.Key !== key;
  }

  async startUploadSession(
    parentId: string,
    requestedName: string,
    mimeType?: string,
  ): Promise<string> {
    this.abortIdleUploads(Date.now());
    const fileName = await pickFreeName(requestedName, (name) =>
      this.isKeyFree(this.objectKey(parentId, name)),
    );
    const key = this.objectKey(parentId, fileName);
    const resolvedMime =
      mimeType || getMimeType(fileName) || "application/octet-stream";

    const res = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: resolvedMime,
      }),
    );
    if (!res.UploadId) {
      throw new Error("S3 did not return a multipart upload id.");
    }

    const token = crypto.randomUUID();
    this.uploads.set(token, {
      key,
      uploadId: res.UploadId,
      parentId,
      fileName,
      mimeType: resolvedMime,
      received: 0,
      pending: [],
      pendingBytes: 0,
      parts: [],
      touchedAt: Date.now(),
    });
    return token;
  }

  async appendUploadSession(
    sessionToken: string,
    chunk: ArrayBuffer,
    offset?: number,
  ): Promise<void> {
    this.abortIdleUploads(Date.now());
    const upload = this.acceptChunk(sessionToken, chunk, offset);
    if (upload.pendingBytes < MULTIPART_PART_BYTES) return;

    try {
      await this.flushPart(upload);
    } catch (err) {
      logger.error({ err, key: upload.key }, "[S3] Upload part failed");
      await this.abortUpload(sessionToken, upload);
      throw err;
    }
  }

  async finishUploadSession(
    sessionToken: string,
    chunk: ArrayBuffer,
    offset?: number,
  ): Promise<ZeeFile | null> {
    const upload = this.acceptChunk(sessionToken, chunk, offset);

    try {
      // The last part may be smaller than 5 MiB; a file smaller than one part
      // is uploaded as a single part.
      if (upload.pendingBytes > 0 || upload.parts.length === 0) {
        await this.flushPart(upload);
      }
      await this.client.send(
        new CompleteMultipartUploadCommand({
          Bucket: this.bucket,
          Key: upload.key,
          UploadId: upload.uploadId,
          MultipartUpload: { Parts: upload.parts },
        }),
      );
    } catch (err) {
      logger.error({ err, key: upload.key }, "[S3] Multipart upload failed");
      await this.abortUpload(sessionToken, upload);
      return null;
    }

    this.uploads.delete(sessionToken);
    return {
      id: `${ID_PREFIX}${upload.key}`,
      name: upload.fileName,
      mimeType: upload.mimeType,
      size: String(upload.received),
      modifiedTime: new Date().toISOString(),
      isFolder: false,
      source: "s3",
      hasThumbnail: upload.mimeType.startsWith("image/"),
      parents: [upload.parentId],
    };
  }

  private acceptChunk(
    sessionToken: string,
    chunk: ArrayBuffer,
    offset: number | undefined,
  ): MultipartUpload {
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
    upload.pending.push(Buffer.from(chunk));
    upload.pendingBytes += chunk.byteLength;
    upload.received += chunk.byteLength;
    upload.touchedAt = Date.now();
    return upload;
  }

  private async flushPart(upload: MultipartUpload): Promise<void> {
    const body = Buffer.concat(upload.pending);
    upload.pending = [];
    upload.pendingBytes = 0;
    const partNumber = upload.parts.length + 1;

    const res = await this.client.send(
      new UploadPartCommand({
        Bucket: this.bucket,
        Key: upload.key,
        UploadId: upload.uploadId,
        PartNumber: partNumber,
        Body: body,
      }),
    );
    if (!res.ETag) {
      throw new Error(`S3 returned no ETag for part ${partNumber}.`);
    }
    upload.parts.push({ PartNumber: partNumber, ETag: res.ETag });
  }

  private async abortUpload(
    sessionToken: string,
    upload: MultipartUpload,
  ): Promise<void> {
    this.uploads.delete(sessionToken);
    await this.client
      .send(
        new AbortMultipartUploadCommand({
          Bucket: this.bucket,
          Key: upload.key,
          UploadId: upload.uploadId,
        }),
      )
      .catch((err: unknown) =>
        logger.warn({ err, key: upload.key }, "[S3] Abort upload failed"),
      );
  }

  private abortIdleUploads(now: number): void {
    for (const [token, upload] of this.uploads) {
      if (now - upload.touchedAt > UPLOAD_SESSION_IDLE_MS) {
        void this.abortUpload(token, upload);
      }
    }
  }

  async deleteFile(fileId: string): Promise<boolean> {
    // Not toKey(): that builds folder prefixes and appends a slash, and S3
    // reports success when asked to delete a key that does not exist.
    const key = fileId.startsWith(ID_PREFIX)
      ? fileId.slice(ID_PREFIX.length)
      : fileId;
    if (!key) return false;
    try {
      if (key.endsWith("/")) {
        // Deleting the marker of a folder with content would remove nothing.
        const res = await this.client.send(
          new ListObjectsV2Command({
            Bucket: this.bucket,
            Prefix: key,
            MaxKeys: 2,
          }),
        );
        if (res.Contents?.some((obj) => obj.Key !== key)) {
          logger.warn({ key }, "S3 delete refused: folder is not empty");
          return false;
        }
      }
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return true;
    } catch (err) {
      logger.error({ err, key }, "S3 delete failed");
      return false;
    }
  }
}
