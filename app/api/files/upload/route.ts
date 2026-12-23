import { logger } from "@/lib/logger";

import { getErrorMessage } from "@/lib/errors";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/drive";
import {
  createDriveUploadUrl,
  resolveDriveUploadUrl,
} from "@/lib/drive/upload-session";
import { createEditorRoute } from "@/lib/api-middleware";
import { logActivity } from "@/lib/activityLogger";
import { invalidateFolderCache } from "@/lib/cache";
import { z } from "zod";
import { getActiveProvider } from "@/lib/storage/providers";
import { UploadSessionError } from "@/lib/storage/providers/types";
import { LocalChunkRequestError } from "@/lib/storage/local";
import { canModifyAll } from "@/lib/editor-access";

/** The local folder a `local-storage-upload://<parent>/<name>` URL writes into. */
function localUploadParent(uploadUrl: string): string {
  const rest = uploadUrl.slice("local-storage-upload://".length);
  return decodeURIComponent(rest.slice(0, rest.indexOf("/")));
}
export const maxDuration = 60;

const uploadInitBodySchema = z.object({
  name: z.string().min(1),
  mimeType: z.string().min(1),
  parentId: z.string().min(1),
  size: z.number().nonnegative(),
});

const uploadQuerySchema = z
  .object({
    type: z.enum(["init", "chunk"]),
    uploadUrl: z.string().url().optional(),
    parentId: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type === "chunk" && !value.uploadUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["uploadUrl"],
        message: "uploadUrl wajib diisi untuk chunk upload.",
      });
    }
  });

// Providers without session streaming (WebDAV) buffer the file in memory
// until the last chunk. Each upload gets its own random id at init (two
// uploads with the same file name used to share one buffer), a size cap,
// and is dropped when idle so abandoned uploads cannot exhaust memory (Z2-15).
const PROVIDER_UPLOAD_MAX_BYTES = 200 * 1024 * 1024;
const PROVIDER_UPLOAD_IDLE_MS = 15 * 60 * 1000;
const PROVIDER_UPLOAD_PREFIX = "provider-upload://";

interface BufferedUpload {
  fileName: string;
  chunks: Buffer[];
  totalSize: number;
  touchedAt: number;
}

const providerBuffers = new Map<string, BufferedUpload>();

function dropIdleProviderUploads(now: number): void {
  for (const [id, upload] of providerBuffers) {
    if (now - upload.touchedAt > PROVIDER_UPLOAD_IDLE_MS) {
      providerBuffers.delete(id);
    }
  }
}

export const POST = createEditorRoute(
  async ({ request, session, query }) => {
    const uploadType = query.type;

    try {
      if (uploadType === "init") {
        const body = await request.json();
        const parsedBody = uploadInitBodySchema.safeParse(body);
        if (!parsedBody.success) {
          return NextResponse.json(
            {
              error: "Input upload init tidak valid.",
              details: parsedBody.error.issues,
            },
            { status: 400 },
          );
        }

        const { name, mimeType, parentId, size } = parsedBody.data;

        if (!(await canModifyAll(request, session, [parentId]))) {
          return NextResponse.json(
            { error: "Access denied." },
            { status: 403 },
          );
        }

        if (parentId.startsWith("local-storage:")) {
          const { cleanupIdleLocalUploads } =
            await import("@/lib/storage/local");
          // Sweep stale .partial files from aborted uploads whenever a new
          // local upload starts (mirrors dropIdleProviderUploads).
          void cleanupIdleLocalUploads(24 * 60 * 60 * 1000).catch(() => {});
          return NextResponse.json({
            uploadUrl: `local-storage-upload://${encodeURIComponent(
              parentId,
            )}/${encodeURIComponent(name)}`,
          });
        }

        const provider = getActiveProvider();
        if (
          provider &&
          (parentId === provider.rootId ||
            parentId.startsWith(provider.idPrefix))
        ) {
          // Use session-based streaming upload if the provider supports it
          // (Dropbox upload sessions, S3 multipart uploads). This avoids
          // buffering the entire file in server memory.
          if (provider.startUploadSession) {
            const sessionToken = await provider.startUploadSession(
              parentId,
              name,
              mimeType,
            );
            return NextResponse.json({
              uploadUrl: `provider-session://${sessionToken}`,
            });
          }

          // Fallback: buffer entire file server-side (for providers without
          // session support, i.e. WebDAV). Works for small files; large files
          // need provider-specific streaming (add session methods above).
          if (size > PROVIDER_UPLOAD_MAX_BYTES) {
            return NextResponse.json(
              { error: "File too large for this storage provider." },
              { status: 413 },
            );
          }
          dropIdleProviderUploads(Date.now());
          const uploadId = crypto.randomUUID();
          providerBuffers.set(uploadId, {
            fileName: name,
            chunks: [],
            totalSize: 0,
            touchedAt: Date.now(),
          });
          return NextResponse.json({
            uploadUrl: `${PROVIDER_UPLOAD_PREFIX}${uploadId}`,
            useProvider: true,
            mimeType,
            size,
          });
        }

        const accessToken = await getAccessToken();
        const metadata = {
          name,
          mimeType,
          parents: [parentId],
        };

        const response = await fetch(
          "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
              "X-Upload-Content-Length": size.toString(),
              "X-Upload-Content-Type": mimeType,
            },
            body: JSON.stringify(metadata),
          },
        );

        if (!response.ok) {
          throw new Error(
            "Gagal menginisialisasi sesi upload dengan Google Drive.",
          );
        }

        const uploadUrl = await createDriveUploadUrl(
          response.headers.get("Location"),
          session.user?.email ?? "",
        );
        return NextResponse.json({ uploadUrl });
      } else if (uploadType === "chunk") {
        const uploadUrl = query.uploadUrl!;
        const parentId = query.parentId;

        // Chunk URLs come from the client, so re-check the folder they write
        // into. Drive uploads were scoped when the session was created.
        const chunkTarget = uploadUrl.startsWith("local-storage-upload://")
          ? localUploadParent(uploadUrl)
          : uploadUrl.startsWith("provider-")
            ? parentId || getActiveProvider()?.rootId
            : undefined;
        if (
          chunkTarget &&
          !(await canModifyAll(request, session, [chunkTarget]))
        ) {
          return NextResponse.json(
            { error: "Access denied." },
            { status: 403 },
          );
        }

        if (uploadUrl.startsWith("provider-session://")) {
          const sessionToken = uploadUrl.slice("provider-session://".length);
          const provider = getActiveProvider();
          const parent = parentId || provider?.rootId || "";

          if (!provider?.appendUploadSession || !provider.finishUploadSession) {
            return NextResponse.json(
              { error: "Storage provider tidak mendukung session upload." },
              { status: 400 },
            );
          }

          const chunkBuffer = await request.arrayBuffer();
          const rangeMatch = (request.headers.get("Content-Range") || "").match(
            /bytes (\d+)-(\d+)\/(\d+)/,
          );
          const [start, end, total] = rangeMatch
            ? rangeMatch.slice(1, 4).map(Number)
            : [NaN, NaN, NaN];
          // The provider checks that `start` continues the upload; the range
          // itself must match the bytes sent.
          if (end - start + 1 !== chunkBuffer.byteLength || end >= total) {
            return NextResponse.json(
              { error: "Invalid Content-Range for this upload." },
              { status: 400 },
            );
          }

          if (end + 1 !== total) {
            await provider.appendUploadSession(
              sessionToken,
              chunkBuffer,
              start,
            );
            return NextResponse.json({ status: "partial" });
          }

          const file = await provider.finishUploadSession(
            sessionToken,
            chunkBuffer,
            start,
          );

          if (!file) {
            throw new Error("Gagal mengunggah file ke storage provider.");
          }

          if (parent) {
            await invalidateFolderCache(parent);
          }

          void logActivity("UPLOAD", {
            itemName: file.name,
            itemId: file.id,
            itemSize: file.size,
            userEmail: session.user?.email,
            status: "success",
            metadata: {
              operation: "file_upload",
              fileId: file.id,
              parentId: parent,
              uploadType: "chunk",
            },
          });

          return NextResponse.json({ status: "completed", file });
        }

        if (uploadUrl.startsWith(PROVIDER_UPLOAD_PREFIX)) {
          const uploadId = uploadUrl.slice(PROVIDER_UPLOAD_PREFIX.length);
          dropIdleProviderUploads(Date.now());
          const entry = providerBuffers.get(uploadId);
          if (!entry) {
            return NextResponse.json(
              { error: "Upload session not found or expired." },
              { status: 404 },
            );
          }
          const provider = getActiveProvider();
          const parent = parentId || provider?.rootId || "";

          if (!provider) {
            return NextResponse.json(
              { error: "Tidak ada storage provider aktif." },
              { status: 400 },
            );
          }

          const contentRange = request.headers.get("Content-Range") || "";
          const rangeMatch = contentRange.match(/bytes (\d+)-(\d+)\/(\d+)/);
          const chunkBuffer = Buffer.from(await request.arrayBuffer());
          const [start, end, total] = rangeMatch
            ? rangeMatch.slice(1, 4).map(Number)
            : [NaN, NaN, NaN];

          // Chunks must arrive in order, match their declared range, and stay
          // under the cap; anything else would assemble a corrupt file.
          if (
            start !== entry.totalSize ||
            end - start + 1 !== chunkBuffer.length ||
            end >= total ||
            total > PROVIDER_UPLOAD_MAX_BYTES
          ) {
            return NextResponse.json(
              { error: "Invalid Content-Range for this upload." },
              { status: 400 },
            );
          }

          entry.chunks.push(chunkBuffer);
          entry.totalSize += chunkBuffer.length;
          entry.touchedAt = Date.now();

          const isLast = end + 1 === total;

          if (!isLast) {
            return NextResponse.json({ status: "partial" });
          }

          const fullBuffer = Buffer.concat(entry.chunks);
          providerBuffers.delete(uploadId);

          const file = await provider.uploadFile(
            parent,
            entry.fileName,
            fullBuffer,
            request.headers.get("Content-Type") || undefined,
          );

          if (!file) {
            throw new Error("Gagal mengunggah file ke storage provider.");
          }

          if (parent) {
            await invalidateFolderCache(parent);
          }

          void logActivity("UPLOAD", {
            itemName: file.name,
            itemId: file.id,
            itemSize: file.size,
            userEmail: session.user?.email,
            status: "success",
            metadata: {
              operation: "file_upload",
              fileId: file.id,
              parentId: parent,
              uploadType: "chunk",
            },
          });

          return NextResponse.json({ status: "completed", file });
        }

        if (uploadUrl.startsWith("local-storage-upload://")) {
          const { saveLocalChunk } = await import("@/lib/storage/local");
          const chunkBuffer = await request.arrayBuffer();
          const contentRange = request.headers.get("Content-Range") || "";

          const result = await saveLocalChunk(
            uploadUrl,
            chunkBuffer,
            contentRange,
          );

          if (result.status === "completed" && result.file) {
            if (parentId) {
              await invalidateFolderCache(parentId);
            }

            void logActivity("UPLOAD", {
              itemName: result.file.name,
              itemId: result.file.id,
              itemSize: result.file.size,
              userEmail: session.user?.email,
              status: "success",
              metadata: {
                operation: "file_upload",
                fileId: result.file.id,
                parentId: parentId || undefined,
                uploadType: "chunk",
              },
            });
          }

          return NextResponse.json(result);
        }

        const contentRange = request.headers.get("Content-Range");
        const contentLength = request.headers.get("Content-Length");

        const googleUrl = await resolveDriveUploadUrl(
          uploadUrl,
          session.user?.email ?? "",
        );
        if (!googleUrl || !contentRange) {
          return NextResponse.json(
            { error: "Parameter uploadUrl tidak valid atau header kurang." },
            { status: 400 },
          );
        }

        const chunkBuffer = await request.arrayBuffer();
        const driveResponse = await fetch(googleUrl, {
          method: "PUT",
          headers: {
            "Content-Length":
              contentLength || chunkBuffer.byteLength.toString(),
            "Content-Range": contentRange,
          },
          body: chunkBuffer,
        });

        if (driveResponse.status === 308) {
          return NextResponse.json({ status: "partial" });
        }

        if (driveResponse.ok) {
          const fileData = await driveResponse.json();

          if (parentId) {
            await invalidateFolderCache(parentId);
          }

          void logActivity("UPLOAD", {
            itemName: fileData.name,
            itemId: fileData.id,
            itemSize: fileData.size,
            userEmail: session.user?.email,
            status: "success",
            metadata: {
              operation: "file_upload",
              fileId: fileData.id,
              parentId: parentId || undefined,
              mimeType: fileData.mimeType,
              uploadType: "chunk",
            },
          });
          return NextResponse.json({ status: "completed", file: fileData });
        }

        throw new Error("Gagal mengunggah chunk ke Google Drive.");
      } else {
        return NextResponse.json(
          { error: "Invalid upload type" },
          { status: 400 },
        );
      }
    } catch (error: unknown) {
      if (error instanceof UploadSessionError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.status },
        );
      }
      if (error instanceof LocalChunkRequestError) {
        // Bad Content-Range, invalid name, or a path outside the local root:
        // the client sent something wrong, so answer 400 instead of 500.
        logger.error({ err: error }, "Upload chunk rejected");
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      const errorMessage = getErrorMessage(
        error,
        "Terjadi kesalahan tidak dikenal.",
      );
      logger.error({ err: error }, "Upload API Error");
      return NextResponse.json(
        { error: errorMessage || "Internal Server Error." },
        { status: 500 },
      );
    }
  },
  { querySchema: uploadQuerySchema },
);
