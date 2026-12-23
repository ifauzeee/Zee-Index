import type { ZeeFile } from "@/types/storage";

export interface ListFilesOptions {
  pageSize?: number;
  pageToken?: string | null;
}

export interface ProviderListResult {
  files: ZeeFile[];
  nextPageToken: string | null;
}

export interface ProviderDownload {
  stream: ReadableStream<Uint8Array>;
  size: number;
  mimeType: string;
  filename: string;
  /** Upstream status when serving a partial (Range) response: 206, or 416
   *  (empty stream) when the range starts past the end of the file. */
  status?: number;
  /** Upstream Content-Range header (bytes a-b/total). */
  contentRange?: string | null;
  /** Actual byte count in the stream (range slice). */
  contentLength?: number | null;
}

/** The answer to a Range that starts past the end of the file. */
export function unsatisfiableRange(
  filename: string,
  size?: number,
): ProviderDownload {
  return {
    stream: new ReadableStream({ start: (controller) => controller.close() }),
    size: size ?? 0,
    mimeType: "application/octet-stream",
    filename,
    status: 416,
    contentRange: size === undefined ? null : `bytes */${size}`,
    contentLength: 0,
  };
}

export interface StorageProvider {
  /** Prefix used to encode provider file/folder ids, e.g. "s3:". */
  readonly idPrefix: string;
  /** Virtual root id for this provider. */
  readonly rootId: string;
  /** Human-readable root name. */
  readonly rootName: string;
  /** Source tag used on ZeeFile.source. */
  readonly source: "s3" | "webdav" | "dropbox";

  listFiles(
    folderId: string,
    opts?: ListFilesOptions,
  ): Promise<ProviderListResult>;
  getFileDetails(fileId: string): Promise<ZeeFile | null>;
  getDownload(
    fileId: string,
    range?: string | null,
  ): Promise<ProviderDownload | null>;
  deleteFile(fileId: string): Promise<boolean>;

  // Optional: create a folder. When unimplemented, folder creation is
  // unsupported for that provider.
  createFolder?(parentId: string, folderName: string): Promise<ZeeFile | null>;

  // Uploads arrive in chunks and are forwarded (S3, Dropbox) or staged on
  // disk (WebDAV), never held whole in memory. `offset` is the chunk's start
  // byte from Content-Range; a chunk that does not continue where the
  // previous one ended is rejected with UploadSessionError. A file whose name
  // is taken is stored under a numbered name, never on top of the old one.
  startUploadSession(
    parentId: string,
    fileName: string,
    mimeType?: string,
  ): Promise<string>;
  appendUploadSession(
    sessionToken: string,
    chunk: ArrayBuffer,
    offset?: number,
  ): Promise<void>;
  finishUploadSession(
    sessionToken: string,
    chunk: ArrayBuffer,
    offset?: number,
  ): Promise<ZeeFile | null>;
}

/** A client mistake in an upload session: unknown session, a chunk out of order, or too much data. */
export class UploadSessionError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 413,
  ) {
    super(message);
    this.name = "UploadSessionError";
  }
}
