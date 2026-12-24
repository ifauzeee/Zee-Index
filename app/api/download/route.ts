import { NextResponse, type NextRequest } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import { getAccessToken, getFileDetailsFromDrive } from "@/lib/drive";
import { logActivity } from "@/lib/activityLogger";
import { trackBandwidth } from "@/lib/analyticsTracker";
import { logger } from "@/lib/logger";
import { ERROR_MESSAGES } from "@/lib/constants";
import { kv } from "@/lib/kv";
import {
  validateDownloadRequest,
  isPlaybackRequest,
  prepareGoogleDriveUrl,
  prepareResponseHeaders,
  isInlineSafeMimeType,
} from "@/lib/services/download";
import { getClientIp } from "@/lib/client-ip";
import {
  applyWatermark,
  isWatermarkable,
  MAX_WATERMARK_BYTES,
} from "@/lib/watermark";
import { getAnyFileDetails, getDownloadStream } from "@/lib/storage";
import { isProviderId } from "@/lib/storage/providers";
import { isContinuationRange } from "@/lib/storage/byte-range";

export const dynamic = "force-dynamic";

function applyPreviewResponseHeaders(headers: Headers, mimeType: string) {
  const disposition = headers.get("Content-Disposition");
  if (isInlineSafeMimeType(mimeType)) {
    headers.set(
      "Content-Disposition",
      disposition ? disposition.replace(/^attachment\b/i, "inline") : "inline",
    );
  }
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  headers.set("Pragma", "no-cache");
  headers.set("Expires", "0");
}

/**
 * Watermark a whole file for a watermarked share. Fails closed: if the
 * watermark cannot be applied the file is not served at all (Z2-04).
 */
async function watermarkedBody(
  body: BodyInit | ReadableStream<Uint8Array>,
  mimeType: string,
  watermarkText: string,
): Promise<Buffer | null> {
  const buffer = Buffer.from(await new Response(body).arrayBuffer());
  return applyWatermark(buffer, mimeType, watermarkText);
}

const WATERMARK_FAILED = () =>
  NextResponse.json(
    { error: "Could not apply the watermark to this file." },
    { status: 500 },
  );

const WATERMARK_TOO_LARGE = () =>
  NextResponse.json(
    { error: "This file is too large to be watermarked (50 MB at most)." },
    { status: 413 },
  );

const FILE_NOT_FOUND = () =>
  NextResponse.json({ error: ERROR_MESSAGES.FILE_NOT_FOUND }, { status: 404 });

const FOLDER_NOT_SUPPORTED = () =>
  NextResponse.json(
    { error: ERROR_MESSAGES.FOLDER_DOWNLOAD_NOT_SUPPORTED },
    { status: 400 },
  );

/** Headers from the file's metadata, without opening the file. */
function headResponse(
  request: NextRequest,
  file: { mimeType: string; name: string; size?: string },
  watermarkText: string | null,
  isPreview: boolean,
): Response {
  const headers = prepareResponseHeaders(
    file.mimeType,
    file.name,
    null,
    null,
    null,
    true,
    request.headers.get("origin"),
  );
  // The size after watermarking is only known once it is done.
  const sizeIsKnown = watermarkText === null || !isWatermarkable(file.mimeType);
  if (file.size && sizeIsKnown) headers.set("Content-Length", file.size);
  headers.set("Accept-Ranges", watermarkText === null ? "bytes" : "none");
  if (isPreview) applyPreviewResponseHeaders(headers, file.mimeType);
  return new Response(null, { status: 200, headers });
}

/** Log a download and its bandwidth, at most once in 5 seconds per visitor. */
async function recordDownload(
  request: NextRequest,
  {
    context,
    session,
  }: Pick<
    Awaited<ReturnType<typeof validateDownloadRequest>>,
    "context" | "session"
  >,
  file: { name: string; mimeType: string; size: number },
): Promise<void> {
  const { fileId, shareRecord } = context;
  const userIdentifier = session?.user?.email || getClientIp(request.headers);
  const dedupeKey = `loop_prevent:download:${fileId}:${userIdentifier}`;
  if (await kv.get(dedupeKey)) return;
  await kv.set(dedupeKey, "1", { ex: 5 });

  logActivity("DOWNLOAD", {
    itemName: file.name,
    itemId: fileId,
    itemSize: String(file.size),
    userEmail: session?.user?.email,
    metadata: {
      fileId,
      mimeType: file.mimeType,
      rangeRequest: !!context.range,
      isShareAccess: !!shareRecord,
      shareLinkId: shareRecord?.jti,
    },
  }).catch((err) => logger.error({ err }, "Failed to record activity"));

  if (file.size > 0) {
    trackBandwidth(file.size).catch((err) =>
      logger.warn({ err, fileId }, "Failed to track bandwidth"),
    );
  }
}

async function handleDownload(request: NextRequest) {
  try {
    const { context, session, error } = await validateDownloadRequest(request);
    if (error) {
      return NextResponse.json(
        { error: error.error },
        { status: error.status },
      );
    }

    const { fileId } = context;
    // A byte range would skip the watermark, so watermarked shares are
    // always served whole.
    const watermarkText = context.shareRecord?.hasWatermark
      ? context.shareRecord.watermarkText || ""
      : null;
    const range = watermarkText === null ? context.range : null;
    const exportFormat =
      request.nextUrl.searchParams.get("export") === "pdf" ? "pdf" : null;
    const isPreview = request.nextUrl.searchParams.get("preview") === "1";
    logger.info({ fileId }, "[Download] Starting download");

    const isHead = request.method === "HEAD";
    // Seeking in a video sends many requests; only the first is a download.
    const countsAsDownload = !isContinuationRange(range);

    if (fileId.startsWith("local-storage:") || isProviderId(fileId)) {
      if (isHead) {
        const details = await getAnyFileDetails(fileId);
        if (!details) return FILE_NOT_FOUND();
        if (details.isFolder) return FOLDER_NOT_SUPPORTED();
        return headResponse(request, details, watermarkText, isPreview);
      }

      const download = await getDownloadStream(fileId, range);
      if (!download) return FILE_NOT_FOUND();
      const { stream, size, mimeType, filename, contentRange } = download;

      if (download.status === 416) {
        return new Response(null, {
          status: 416,
          headers: contentRange ? { "Content-Range": contentRange } : {},
        });
      }

      const responseHeaders = prepareResponseHeaders(
        mimeType,
        filename,
        range,
        request.headers.get("Sec-Fetch-Dest"),
        null,
        false,
        request.headers.get("origin"),
      );
      if (isPreview) {
        applyPreviewResponseHeaders(responseHeaders, mimeType);
      }
      responseHeaders.set(
        "Accept-Ranges",
        watermarkText === null ? "bytes" : "none",
      );

      let body: BodyInit = stream;
      if (watermarkText !== null && isWatermarkable(mimeType)) {
        if (size > MAX_WATERMARK_BYTES) {
          await stream.cancel();
          return WATERMARK_TOO_LARGE();
        }
        const watermarked = await watermarkedBody(
          stream,
          mimeType,
          watermarkText,
        );
        if (!watermarked) return WATERMARK_FAILED();
        body = new Uint8Array(watermarked);
        responseHeaders.set("Content-Length", watermarked.length.toString());
      } else {
        responseHeaders.set(
          "Content-Length",
          (download.contentLength ?? size).toString(),
        );
        if (contentRange) responseHeaders.set("Content-Range", contentRange);
      }

      if (countsAsDownload) {
        await recordDownload(
          request,
          { context, session },
          { name: filename, mimeType, size },
        );
      }

      return new Response(body, {
        status: download.status === 206 ? 206 : 200,
        headers: responseHeaders,
      });
    }

    const [accessToken, fileDetails] = await Promise.all([
      getAccessToken(),
      getFileDetailsFromDrive(fileId),
    ]);

    if (!fileDetails) return FILE_NOT_FOUND();
    if (fileDetails.mimeType === "application/vnd.google-apps.folder") {
      return FOLDER_NOT_SUPPORTED();
    }

    const { url, mimeType, filename } = prepareGoogleDriveUrl(
      fileId,
      fileDetails,
      exportFormat,
      isPreview || isPlaybackRequest(request.headers, range),
    );

    const googleRequestHeaders = new Headers();
    googleRequestHeaders.set("Authorization", `Bearer ${accessToken}`);
    googleRequestHeaders.set("User-Agent", "Zee-Index-Streamer/1.0");
    googleRequestHeaders.set("Accept-Encoding", "identity");

    const isGoogleDoc = fileDetails.mimeType.startsWith(
      "application/vnd.google-apps.",
    );

    if (range && !isGoogleDoc) {
      googleRequestHeaders.set("Range", range);
    }

    if (isHead) {
      return headResponse(
        request,
        { mimeType, name: filename, size: fileDetails.size },
        watermarkText,
        isPreview,
      );
    }

    const fileSize = parseInt(fileDetails.size || "0", 10);
    if (
      watermarkText !== null &&
      isWatermarkable(mimeType) &&
      fileSize > MAX_WATERMARK_BYTES
    ) {
      return WATERMARK_TOO_LARGE();
    }

    const controller = new AbortController();
    const downloadTimeout = parseInt(
      process.env.DOWNLOAD_TIMEOUT_MS || "60000",
      10,
    );
    const timeoutId = setTimeout(() => controller.abort(), downloadTimeout);

    const googleResponse = await fetch(url, {
      headers: googleRequestHeaders,
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    }).finally(() => clearTimeout(timeoutId));

    if (!googleResponse.ok || googleResponse.status === 204) {
      const errorJson =
        googleResponse.status !== 204
          ? await googleResponse.json().catch(() => ({}))
          : {};
      logger.error(
        { status: googleResponse.status, errorJson, fileId },
        "Google Drive API Error",
      );
      return NextResponse.json(
        {
          error:
            googleResponse.status === 204
              ? "Google Drive returned an empty response. The access token may have expired."
              : "Failed to fetch the file from Google Drive",
        },
        { status: googleResponse.status === 204 ? 502 : googleResponse.status },
      );
    }

    const responseHeaders = prepareResponseHeaders(
      mimeType,
      filename,
      range,
      request.headers.get("Sec-Fetch-Dest"),
      googleResponse,
      false,
      request.headers.get("origin"),
    );
    if (isPreview) {
      applyPreviewResponseHeaders(responseHeaders, mimeType);
    }
    // Both are always sent whole. Saying otherwise makes the PDF viewer ask
    // for parts and read the whole file as if it were one part.
    if (watermarkText !== null || isGoogleDoc) {
      responseHeaders.set("Accept-Ranges", "none");
    }

    if (countsAsDownload) {
      await recordDownload(
        request,
        { context, session },
        { name: fileDetails.name, mimeType, size: fileSize },
      );
    }

    let finalBody: BodyInit | null = googleResponse.body;

    if (
      watermarkText !== null &&
      isWatermarkable(mimeType) &&
      googleResponse.body
    ) {
      const watermarked = await watermarkedBody(
        googleResponse.body,
        mimeType,
        watermarkText,
      );
      if (!watermarked) return WATERMARK_FAILED();
      finalBody = new Uint8Array(watermarked);
      responseHeaders.set("Content-Length", watermarked.length.toString());
    }

    return new Response(finalBody, {
      status: googleResponse.status,
      headers: responseHeaders,
    });
  } catch (error: unknown) {
    logger.error({ err: error }, "Download API Error");
    return NextResponse.json(
      {
        error: ERROR_MESSAGES.INTERNAL_SERVER_ERROR,
      },
      { status: 500 },
    );
  }
}

export const GET = createPublicRoute(
  async ({ request }) => {
    return await handleDownload(request);
  },
  { rateLimit: false, permission: "files:read" },
);

export const HEAD = createPublicRoute(
  async ({ request }) => {
    return await handleDownload(request);
  },
  { rateLimit: false, permission: "files:read" },
);
