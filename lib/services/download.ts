import { type NextRequest } from "next/server";
import type { ShareLink as DbShareLink } from "@prisma/client";
import type { Session } from "next-auth";
import { collectAccessTokens } from "@/lib/auth";
import { getVerifiedSession } from "@/lib/verified-session";
import {
  recordShareView,
  resolveShareGrant,
  shareGrantToken,
} from "@/lib/share-grant";
import { getClientIp } from "@/lib/client-ip";
import { normalizeLocalStorageId } from "@/lib/storage/local";
import { isProviderId } from "@/lib/storage/providers";
import { isContinuationRange } from "@/lib/storage/byte-range";
import { isDriveId } from "@/lib/drive/ids";
import { checkRateLimit } from "@/lib/ratelimit";
import { isAccessRestricted } from "@/lib/securityUtils";
import { isStreamTokenFor } from "@/lib/unlock-tokens";
import type { DriveFile } from "@/lib/drive";
import {
  EXPORT_TYPE_MAP,
  ERROR_MESSAGES,
  GOOGLE_DRIVE_API_BASE_URL,
} from "@/lib/constants";

const SHARE_DENIAL_MESSAGES = {
  invalid: ERROR_MESSAGES.INVALID_SHARE_TOKEN,
  revoked: ERROR_MESSAGES.SHARE_LINK_REVOKED,
  max_uses: ERROR_MESSAGES.SHARE_MAX_USES_REACHED,
  login_required: "Login required.",
} as const;

interface DownloadContext {
  fileId: string;
  shareToken: string | null;
  accessTokenParam: string | null;
  range: string | null;
  isStream: boolean;
  shareRecord?: DbShareLink;
}

type DownloadErrorType = {
  error: string;
  status: number;
};

function getDownloadRateLimitIdentifier(
  request: NextRequest,
  fileId: string | null,
): string {
  const requester = getClientIp(request.headers);

  return `${requester}:${fileId || "unknown"}`;
}

function createEmptyDownloadContext(): DownloadContext {
  return {
    fileId: "",
    shareToken: null,
    accessTokenParam: null,
    range: null,
    isStream: false,
  };
}

/**
 * Drive ids must be Drive ids. Local-storage and provider ids are paths, so
 * any file name is allowed (`&`, `+`, accents, CJK, ...); traversal is
 * handled by their normalizers. Only control characters are refused.
 */
export function isValidDownloadId(fileId: string): boolean {
  if (fileId.startsWith("local-storage:") || isProviderId(fileId)) {
    return fileId.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(fileId);
  }
  return isDriveId(fileId);
}

export async function validateDownloadRequest(request: NextRequest): Promise<{
  context: DownloadContext;
  session: Session | null;
  error?: DownloadErrorType;
}> {
  const { searchParams } = new URL(request.url);
  const fileId = searchParams.get("fileId");
  const shareToken = searchParams.get("share_token");
  const accessTokenParam = searchParams.get("access_token");
  const range = request.headers.get("range");
  const rateLimitType = isContinuationRange(range) ? "API" : "DOWNLOAD";
  const { success } = await checkRateLimit(
    request,
    rateLimitType,
    getDownloadRateLimitIdentifier(request, fileId),
  );
  if (!success) {
    return {
      context: createEmptyDownloadContext(),
      session: null,
      error: { error: ERROR_MESSAGES.DOWNLOAD_LIMIT_EXCEEDED, status: 429 },
    };
  }

  const session = await getVerifiedSession();
  let shareRecord: DbShareLink | undefined;
  let shareTokens: string[] = [];

  if (shareToken) {
    const grant = await resolveShareGrant(shareToken, session);
    if (!grant.ok) {
      return {
        context: createEmptyDownloadContext(),
        session,
        error: {
          error: SHARE_DENIAL_MESSAGES[grant.reason],
          status: 401,
        },
      };
    }
    shareRecord = grant.record;
    // The share opens its own item (and a shared folder's contents) even
    // inside a protected folder, and nothing else (Z2-04).
    shareTokens = grant.itemIds.map(shareGrantToken);

    if (shareRecord.preventDownload) {
      // View-only shares must keep working for genuine in-document media
      // (browsers send `Sec-Fetch-Dest` for <video>/<audio>/<img>/<object>),
      // but must deny every other consumer: curl/scripts (no header at all),
      // fetch()/XHR (`empty`), or a plain document navigation (`document`).
      // The exception is our own PDF viewer, which can only fetch().
      const secFetchDest = request.headers.get("sec-fetch-dest");
      const inlinePlayback =
        secFetchDest === "video" ||
        secFetchDest === "audio" ||
        secFetchDest === "img" ||
        secFetchDest === "object" ||
        secFetchDest === "embed" ||
        (secFetchDest === "empty" &&
          request.headers.get("sec-fetch-site") === "same-origin" &&
          searchParams.get("preview") === "1");
      if (!inlinePlayback) {
        return {
          context: createEmptyDownloadContext(),
          session,
          error: { error: ERROR_MESSAGES.SHARE_DOWNLOAD_DISABLED, status: 401 },
        };
      }
    }
  }

  if (!fileId) {
    return {
      context: createEmptyDownloadContext(),
      session,
      error: { error: ERROR_MESSAGES.MISSING_FILE_ID, status: 400 },
    };
  }

  if (!isValidDownloadId(fileId)) {
    return {
      context: createEmptyDownloadContext(),
      session,
      error: { error: ERROR_MESSAGES.INVALID_FILE_ID, status: 400 },
    };
  }

  const userRole = session?.user?.role;

  const context: DownloadContext = {
    fileId,
    shareToken,
    accessTokenParam,
    range,
    isStream: !!range,
    shareRecord,
  };

  if (fileId.startsWith("local-storage:")) {
    const normalizedFileId = normalizeLocalStorageId(fileId);
    if (normalizedFileId === null) {
      return {
        context,
        session,
        error: {
          error: ERROR_MESSAGES.INVALID_FILE_ID,
          status: 400,
        },
      };
    }
    context.fileId = normalizedFileId;
  }

  const streamToken = searchParams.get("stream_token");
  if (
    streamToken &&
    !shareRecord &&
    (await isStreamTokenFor(streamToken, context.fileId))
  ) {
    return { context, session };
  }

  let localTokens: string[] = [];
  if (fileId.startsWith("local-storage:") && userRole !== "ADMIN") {
    const hasAccess = await import("@/lib/auth").then((m) =>
      m.checkLocalStorageAccess(request),
    );
    if (!hasAccess) {
      return {
        context: createEmptyDownloadContext(),
        session,
        error: {
          error: ERROR_MESSAGES.LOCAL_STORAGE_AUTH_REQUIRED,
          status: 401,
        },
      };
    }
    // A valid unlock cookie grants the local-storage root token so the
    // global local lock alone does not hide already-authorized files.
    localTokens = ["local-storage:"];
  }

  if (userRole !== "ADMIN") {
    // An API key is not a folder token; it was already checked in proxy.ts.
    const authHeader =
      request.headers.get("x-auth-method") === "api-key"
        ? null
        : request.headers.get("Authorization");
    const token = authHeader?.split(" ")[1] || accessTokenParam;
    const folderTokenIds = await collectAccessTokens(
      request.cookies.getAll(),
      token,
    );

    const isRestricted = await isAccessRestricted(
      fileId,
      [...localTokens, ...folderTokenIds, ...shareTokens],
      session?.user?.email,
    );

    if (isRestricted) {
      return {
        context: createEmptyDownloadContext(),
        session,
        error: { error: ERROR_MESSAGES.ACCESS_DENIED, status: 403 },
      };
    }
  }

  if (shareRecord) {
    const view = await recordShareView(
      shareRecord.jti,
      session?.user?.email || getClientIp(request.headers),
    );
    if (view === "limit_reached") {
      return {
        context: createEmptyDownloadContext(),
        session,
        error: {
          error: SHARE_DENIAL_MESSAGES.max_uses,
          status: 401,
        },
      };
    }
  }

  return {
    context,
    session,
  };
}

/**
 * Whether a media element is asking, rather than someone saving the file.
 * Browsers leave Sec-Fetch-Dest out on plain HTTP; players then still send a
 * range.
 */
export function isPlaybackRequest(
  headers: Headers,
  range: string | null,
): boolean {
  const dest = headers.get("sec-fetch-dest");
  return dest ? dest === "video" || dest === "audio" : range !== null;
}

export function prepareGoogleDriveUrl(
  fileId: string,
  fileDetails: Pick<DriveFile, "mimeType" | "name">,
  exportFormat?: "pdf" | null,
  forPlayback = false,
): { url: string; mimeType: string; filename: string } {
  let downloadUrl = `${GOOGLE_DRIVE_API_BASE_URL}/files/${fileId}?alt=media&supportsAllDrives=true`;
  let responseMimeType = fileDetails.mimeType;
  let responseFileName = fileDetails.name;

  const isGoogleDoc = fileDetails.mimeType.startsWith(
    "application/vnd.google-apps.",
  );

  if (isGoogleDoc) {
    const exportInfo =
      exportFormat === "pdf"
        ? {
            mime: "application/pdf",
            ext: ".pdf",
          }
        : EXPORT_TYPE_MAP[
            fileDetails.mimeType as keyof typeof EXPORT_TYPE_MAP
          ] || {
            mime: "application/pdf",
            ext: ".pdf",
          };
    downloadUrl = `${GOOGLE_DRIVE_API_BASE_URL}/files/${fileId}/export?mimeType=${encodeURIComponent(exportInfo.mime)}&supportsAllDrives=true`;
    responseMimeType = exportInfo.mime;
    if (!responseFileName.endsWith(exportInfo.ext)) {
      responseFileName += exportInfo.ext;
    }
  } else if (
    forPlayback &&
    (responseMimeType === "video/x-matroska" ||
      responseFileName.toLowerCase().endsWith(".mkv"))
  ) {
    // Browsers refuse the real type but can often play the content.
    responseMimeType = "video/mp4";
  }

  return {
    url: downloadUrl,
    mimeType: responseMimeType,
    filename: responseFileName,
  };
}

const INLINE_SAFE_MIME_TYPE =
  /^(image\/(png|jpe?g|gif|webp|avif|bmp)|video\/.+|audio\/.+|application\/pdf|text\/plain|text\/vtt)$/i;

/**
 * Only these types may be rendered by the browser in the document context.
 * Everything else — notably `text/html`, `image/svg+xml`, and any scripting
 * or markup type — is served as an opaque octet-stream download, so a file
 * served from the app can never execute as script or markup.
 */
export function isInlineSafeMimeType(mimeType: string): boolean {
  return INLINE_SAFE_MIME_TYPE.test(mimeType);
}

export function prepareResponseHeaders(
  mimeType: string,
  filename: string,
  range: string | null,
  secFetchDest: string | null,
  googleResponse: Response | null,
  isHEAD: boolean = false,
  requestOrigin?: string | null,
): Headers {
  const responseHeaders = new Headers();
  const encodedFileName = encodeURIComponent(filename).replace(
    /['()]/g,
    (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase(),
  );

  const inlineSafe = isInlineSafeMimeType(mimeType);
  const servedMimeType = inlineSafe ? mimeType : "application/octet-stream";

  const isDirectDownload = !range && !secFetchDest;
  const disposition = isDirectDownload || !inlineSafe ? "attachment" : "inline";

  responseHeaders.set("Content-Type", servedMimeType);
  responseHeaders.set(
    "Content-Disposition",
    `${disposition}; filename="${encodedFileName}"; filename*=UTF-8''${encodedFileName}`,
  );

  const isVideoOrAudio =
    mimeType.startsWith("video/") || mimeType.startsWith("audio/");
  if (isVideoOrAudio) {
    responseHeaders.set(
      "Cache-Control",
      "private, max-age=604800, no-transform",
    );
  } else {
    responseHeaders.set("Cache-Control", "private, max-age=3600, no-transform");
  }

  responseHeaders.set("X-Accel-Buffering", "no");
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  responseHeaders.set("Connection", "keep-alive");

  // Validate origin against allowed list instead of reflecting arbitrary values.
  // This prevents an attacker from making cross-origin requests from any domain.
  const appOrigin = process.env.NEXTAUTH_URL || "";
  const allowedOrigins = appOrigin
    ? [
        appOrigin,
        ...(process.env.ALLOWED_ORIGINS || "").split(",").filter(Boolean),
      ]
    : [];
  const allowedOrigin =
    requestOrigin && allowedOrigins.includes(requestOrigin)
      ? requestOrigin
      : appOrigin;
  if (allowedOrigin) {
    responseHeaders.set("Access-Control-Allow-Origin", allowedOrigin);
    responseHeaders.set(
      "Access-Control-Expose-Headers",
      "Content-Range, Content-Length, Accept-Ranges",
    );
  }

  if (isHEAD) return responseHeaders;

  // responseHeaders.set("Transfer-Encoding", "chunked");

  const contentRange = googleResponse?.headers.get("Content-Range");
  if (contentRange) {
    responseHeaders.set("Content-Range", contentRange);
  }

  const contentLength = googleResponse?.headers.get("Content-Length");
  if (contentLength) {
    responseHeaders.set("Content-Length", contentLength);
  }

  responseHeaders.set("Accept-Ranges", "bytes");

  return responseHeaders;
}
