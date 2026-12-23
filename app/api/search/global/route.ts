import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import {
  getAccessToken,
  DriveFile,
  getAllDescendantFolders,
  searchFilesInFolders,
} from "@/lib/drive";
import { collectAccessTokens, isProtected } from "@/lib/auth";
import { validateShareToken } from "@/lib/auth";
import { isAccessRestricted } from "@/lib/securityUtils";
import { searchIndexedFiles } from "@/lib/search-index";

import { getErrorMessage } from "@/lib/errors";
import { stripHtmlTags } from "@/lib/sanitize";
import { createMinSizeFilter } from "@/lib/drive/query";
import { getSearchCacheVersion } from "@/lib/cache";
import { kv } from "@/lib/kv";

const DRIVE_RESULTS_TTL_SECONDS = 60;
const getMimeQuery = (mimeType?: string | null) => {
  switch (mimeType) {
    case "image":
      return " and mimeType contains 'image/'";
    case "video":
      return " and mimeType contains 'video/'";
    case "audio":
      return " and mimeType contains 'audio/'";
    case "pdf":
      return " and mimeType = 'application/pdf'";
    case "folder":
      return " and mimeType = 'application/vnd.google-apps.folder'";
    default:
      return "";
  }
};

const getDateQuery = (modifiedTime?: string | null) => {
  const now = new Date();
  let dateString = "";

  if (modifiedTime === "today") {
    dateString = new Date(now.setHours(0, 0, 0, 0)).toISOString();
  } else if (modifiedTime === "week") {
    const lastWeek = new Date(now.setDate(now.getDate() - 7));
    dateString = new Date(lastWeek.setHours(0, 0, 0, 0)).toISOString();
  } else if (modifiedTime === "month") {
    const lastMonth = new Date(now.setMonth(now.getMonth() - 1));
    dateString = new Date(lastMonth.setHours(0, 0, 0, 0)).toISOString();
  }

  if (dateString) {
    return ` and modifiedTime > '${dateString}'`;
  }
  return "";
};

export const dynamic = "force-dynamic";

export const GET = createPublicRoute(
  async ({ request, session }) => {
    const isShareAuth = await validateShareToken(request);

    if (!session && !isShareAuth) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 },
      );
    }

    const { searchParams } = new URL(request.url);
    const rawSearchTerm = searchParams.get("q");
    const searchType = searchParams.get("searchType") || "name";
    const mimeType = searchParams.get("mimeType");
    const modifiedTime = searchParams.get("modifiedTime");
    const minSize = searchParams.get("minSize");
    const rootFolderId = process.env.NEXT_PUBLIC_ROOT_FOLDER_ID;

    if (!rawSearchTerm && !mimeType && !modifiedTime && !minSize) {
      return NextResponse.json(
        { error: "Search term is required." },
        { status: 400 },
      );
    }
    if (!rootFolderId) {
      return NextResponse.json(
        { error: "Root folder ID is not configured." },
        { status: 500 },
      );
    }

    const isLargeEnough = createMinSizeFilter(minSize);
    if (!isLargeEnough) {
      return NextResponse.json({ error: "Invalid minSize." }, { status: 400 });
    }

    const sanitizedSearchTerm = stripHtmlTags(rawSearchTerm ?? "");

    try {
      const queryField = searchType === "fullText" ? "fullText" : "name";

      // Raw Drive matches, the same for everyone: access is checked below on
      // every request, so one entry can serve all users.
      const cacheKey = `search:global:v${await getSearchCacheVersion()}:${JSON.stringify(
        [sanitizedSearchTerm, queryField, mimeType, modifiedTime],
      )}`;
      let driveFiles = await kv.get<DriveFile[]>(cacheKey).catch(() => null);
      if (!driveFiles) {
        const accessToken = await getAccessToken();
        const matches = await searchFilesInFolders(
          accessToken,
          await getAllDescendantFolders(accessToken, rootFolderId),
          sanitizedSearchTerm,
          queryField,
          getMimeQuery(mimeType),
          getDateQuery(modifiedTime),
        );
        driveFiles = matches.files;
        if (matches.complete) {
          await kv
            .set(cacheKey, driveFiles, { ex: DRIVE_RESULTS_TTL_SECONDS })
            .catch((err: unknown) =>
              logger.warn({ err }, "Failed to cache global search results"),
            );
        }
      }

      const uniqueFiles = new Map(
        driveFiles.filter(isLargeEnough).map((file) => [file.id, file]),
      );

      const isAdmin = session?.user?.role === "ADMIN";

      const bearer = request.headers.get("Authorization")?.split(" ")[1];
      const allowedTokens = await collectAccessTokens(
        request.cookies.getAll(),
        bearer,
      );

      const accessCache = new Map<string, boolean>();

      const processedFilesPromise = Array.from(uniqueFiles.values()).map(
        async (file: DriveFile) => {
          const isFolder =
            file.mimeType === "application/vnd.google-apps.folder";
          const protectedFolder = isFolder ? await isProtected(file.id) : false;

          return {
            ...file,
            isFolder,
            isProtected: protectedFolder,
          };
        },
      );

      const processedFiles = await Promise.all(processedFilesPromise);

      const filteredFiles = await Promise.all(
        processedFiles.map(async (file) => {
          if (isAdmin) return file;
          const restricted = await isAccessRestricted(
            file.id,
            allowedTokens,
            session?.user?.email,
            0,
            20,
            null,
            new Set(),
            accessCache,
          );
          return restricted ? null : file;
        }),
      );

      const merged = filteredFiles.filter((f) => f !== null) as DriveFile[];

      // Merge durable Postgres index results (works even without Drive scope).
      try {
        // The index ignores date and size, so it cannot answer those filters.
        const indexedFiles =
          modifiedTime || minSize
            ? []
            : await searchIndexedFiles({
                query: sanitizedSearchTerm,
                mimeType,
                fullText: searchType === "fullText",
                limit: 100,
              });
        let fromIndex: DriveFile[] = indexedFiles.map(
          (f) =>
            ({
              id: f.id,
              name: f.name,
              mimeType: f.mimeType,
              source: "google-drive",
              parents: [f.folderId],
              modifiedTime: f.modifiedTime.toISOString(),
              hasThumbnail: f.mimeType.startsWith("image/"),
              isFolder: f.mimeType === "application/vnd.google-apps.folder",
              contentText: f.contentText,
            }) as DriveFile,
        );

        if (!isAdmin) {
          fromIndex = (
            await Promise.all(
              fromIndex.map(async (f) => {
                const restricted = await isAccessRestricted(
                  f.id,
                  allowedTokens,
                  session?.user?.email,
                  0,
                  20,
                  null,
                  new Set(),
                  accessCache,
                );
                return restricted ? null : f;
              }),
            )
          ).filter((f): f is DriveFile => f !== null);
        }
        const seen = new Set(merged.map((f) => f.id));
        for (const file of fromIndex) {
          if (!seen.has(file.id)) {
            seen.add(file.id);
            merged.push(file);
          }
        }
      } catch (err) {
        logger.warn({ err }, "Postgres index search skipped");
      }

      return NextResponse.json({ files: merged });
    } catch (error: unknown) {
      const errorMessage = getErrorMessage(
        error,
        "Terjadi kesalahan tidak dikenal.",
      );
      logger.error({ err: errorMessage }, "Global Search API Error");
      return NextResponse.json(
        { error: "Failed to perform global search." },
        { status: 500 },
      );
    }
  },
  { includeSession: true, rateLimit: false },
);
