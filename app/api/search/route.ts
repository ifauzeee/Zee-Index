import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import { getAccessToken, DriveFile } from "@/lib/drive";
import { shareGrantTokens } from "@/lib/share-grant";
import { isAccessRestricted } from "@/lib/securityUtils";
import { jwtVerify } from "jose";
import { kv } from "@/lib/kv";
import { db } from "@/lib/db";
import { searchIndexedFiles } from "@/lib/search-index";
import { logger } from "@/lib/logger";
import { createMinSizeFilter, escapeDriveQueryValue } from "@/lib/drive/query";
import { getSearchCacheVersion } from "@/lib/cache";
import { stripHtmlTags } from "@/lib/sanitize";

const CACHE_TTL = 3600;
const MAX_PAGES = 5;
const PAGE_SIZE = 100;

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
  const now = Date.now();
  let dateString = "";

  if (modifiedTime === "today") {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    dateString = today.toISOString();
  } else if (modifiedTime === "week") {
    const lastWeek = new Date(now - 7 * 24 * 60 * 60 * 1000);
    lastWeek.setHours(0, 0, 0, 0);
    dateString = lastWeek.toISOString();
  } else if (modifiedTime === "month") {
    const lastMonth = new Date(now);
    lastMonth.setMonth(lastMonth.getMonth() - 1);
    lastMonth.setHours(0, 0, 0, 0);
    dateString = lastMonth.toISOString();
  }

  if (dateString) {
    return ` and modifiedTime > '${dateString}'`;
  }
  return "";
};

export const dynamic = "force-dynamic";
export const GET = createPublicRoute(
  async ({ request, session }) => {
    const { searchParams } = new URL(request.url);
    const rawSearchTerm = searchParams.get("q");
    const folderId = searchParams.get("folderId");
    const searchType = searchParams.get("searchType") || "name";
    const mimeType = searchParams.get("mimeType");
    const modifiedTime = searchParams.get("modifiedTime");
    const minSize = searchParams.get("minSize");

    if (!rawSearchTerm && !mimeType && !modifiedTime && !minSize) {
      return NextResponse.json(
        { error: "Search criteria is required." },
        { status: 400 },
      );
    }

    const sanitizedSearchTerm = rawSearchTerm
      ? stripHtmlTags(rawSearchTerm)
      : "";
    const searchTerm = sanitizedSearchTerm
      ? escapeDriveQueryValue(sanitizedSearchTerm)
      : "";

    const isAdmin = session?.user?.role === "ADMIN";
    const authHeader = request.headers.get("Authorization");
    const token = authHeader?.split(" ")[1];
    const allowedTokens: string[] = await shareGrantTokens(
      searchParams.get("share_token"),
      session,
    );

    if (token) {
      try {
        const secret = new TextEncoder().encode(process.env.SHARE_SECRET_KEY!);
        const { payload } = await jwtVerify(token, secret);
        if (payload.folderId) {
          allowedTokens.push(payload.folderId as string);
        }
      } catch {
        // JWT verify failure — no allowed tokens to pass
      }
    }

    const cacheVersion = await getSearchCacheVersion();
    const cacheKey = `search:v${cacheVersion}:${JSON.stringify({
      q: searchTerm,
      folderId,
      searchType,
      mimeType,
      modifiedTime,
      minSize,
      isAdmin,
      user: session?.user?.email ?? "anon",
      tokens: allowedTokens.sort().join(","),
    })}`;

    let cachedData = null;
    try {
      cachedData = await kv.get(cacheKey);
    } catch {
      // cache read failure — fall through to live query
    }

    if (cachedData) {
      return NextResponse.json(cachedData);
    }

    try {
      const accessToken = await getAccessToken();
      const driveUrl = "https://www.googleapis.com/drive/v3/files";
      const queryField = searchType === "fullText" ? "fullText" : "name";

      let driveQuery = "trashed=false";
      if (searchTerm) {
        driveQuery += ` and ${queryField} contains '${searchTerm}'`;
      }

      const fileIdPattern = /^[a-zA-Z0-9_-]+$/;
      if (folderId) {
        if (!fileIdPattern.test(folderId) || folderId.length > 100) {
          return NextResponse.json(
            { error: "Invalid folderId format." },
            { status: 400 },
          );
        }
        driveQuery += ` and '${folderId}' in parents`;
      }

      driveQuery += getMimeQuery(mimeType);
      driveQuery += getDateQuery(modifiedTime);
      const isLargeEnough = createMinSizeFilter(minSize);
      if (!isLargeEnough) {
        return NextResponse.json(
          { error: "Invalid minSize." },
          { status: 400 },
        );
      }

      const allFiles: DriveFile[] = [];
      let nextPageToken: string | undefined;
      let requestPageToken: string | undefined;

      for (let page = 0; page < MAX_PAGES; page++) {
        const params = new URLSearchParams({
          q: driveQuery,
          fields:
            "nextPageToken, files(id, name, mimeType, size, modifiedTime, createdTime, webViewLink, thumbnailLink, hasThumbnail, parents)",
          pageSize: String(PAGE_SIZE),
          supportsAllDrives: "true",
          includeItemsFromAllDrives: "true",
        });
        if (requestPageToken) {
          params.set("pageToken", requestPageToken);
        }

        const response = await fetch(`${driveUrl}?${params.toString()}`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          cache: "no-store",
        });
        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(`Google Drive API Error: ${errorData.error.message}`);
        }

        const data: { files?: DriveFile[]; nextPageToken?: string } =
          await response.json();
        allFiles.push(...(data.files || []).filter(isLargeEnough));
        nextPageToken = data.nextPageToken;
        if (!nextPageToken) break;
        requestPageToken = nextPageToken;
      }

      const [allProtectedFolders, isPrivFolder] = await Promise.all([
        db.protectedFolder
          .findMany({ select: { folderId: true } })
          .then((res: { folderId: string }[]) => {
            const map: Record<string, boolean> = {};
            res.forEach((r: { folderId: string }) => (map[r.folderId] = true));
            return map;
          }),
        import("@/lib/auth").then((m) => m.isPrivateFolder),
      ]);

      const accessCache = new Map<string, boolean>();
      const processedFiles = allFiles.map((file: DriveFile) => {
        const isFolder = file.mimeType === "application/vnd.google-apps.folder";
        const fileId = file.id;
        const isProt = !!allProtectedFolders[fileId];
        const isPriv = isPrivFolder(fileId);

        return {
          ...file,
          isFolder,
          isProtected: isProt || isPriv,
        };
      });

      const filteredFiles = await Promise.all(
        processedFiles.map(async (file: DriveFile) => {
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

      const driveFiles = filteredFiles.filter((f) => f !== null);

      // When searchType=fullText, also merge local Postgres index results
      // (catches files whose Drive fullText index hasn't caught up).
      // The index ignores date and size, so it cannot answer those filters.
      if (
        searchType === "fullText" &&
        searchTerm &&
        !modifiedTime &&
        !minSize
      ) {
        try {
          const indexedFiles = await searchIndexedFiles({
            query: sanitizedSearchTerm,
            mimeType,
            fullText: true,
            limit: 50,
          });
          const seen = new Set(driveFiles.map((f: DriveFile) => f.id));
          for (const f of indexedFiles) {
            if (seen.has(f.id)) continue;
            if (!isAdmin) {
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
              if (restricted) continue;
            }
            seen.add(f.id);
            driveFiles.push({
              ...f,
              source: "google-drive",
              size: f.size != null ? String(f.size) : undefined,
              parents: [f.folderId],
              modifiedTime: f.modifiedTime.toISOString(),
              hasThumbnail: f.mimeType.startsWith("image/"),
              isFolder: f.mimeType === "application/vnd.google-apps.folder",
              contentText: f.contentText,
            } satisfies DriveFile);
          }
        } catch (err) {
          logger.warn({ err }, "Local full-text index search failed");
        }
      }

      const result = {
        files: driveFiles,
        nextPageToken,
      };

      try {
        await kv.set(cacheKey, result, { ex: CACHE_TTL });
      } catch {
        // cache write failure — response still valid, uncached
      }

      return NextResponse.json(result);
    } catch (error) {
      logger.error({ err: error }, "[Search] Search request failed");
      return NextResponse.json(
        { error: "Failed to perform search." },
        { status: 500 },
      );
    }
  },
  { includeSession: true, rateLimit: false },
);
