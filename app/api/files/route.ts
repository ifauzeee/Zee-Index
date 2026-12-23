import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import { listAllFiles } from "@/lib/storage";
import { ZeeFile } from "@/types/storage";
import { isPrivateFolder } from "@/lib/auth";
import { isAccessRestricted } from "@/lib/securityUtils";
import { getProtectedFolderIdsCached } from "@/lib/securityUtils";
import { validateShareToken } from "@/lib/auth";
import { shareGrantTokens } from "@/lib/share-grant";
import { normalizeLocalStorageId } from "@/lib/storage/local";
import { ERROR_MESSAGES } from "@/lib/constants";
import { RequestError, getErrorMessage } from "@/lib/errors";
import { jwtVerify } from "jose";

export const dynamic = "force-dynamic";

export const GET = createPublicRoute(
  async ({ request, session }) => {
    try {
      const isShareAuth = await validateShareToken(request);

      if (
        new URL(request.url).searchParams.has("share_token") &&
        !isShareAuth
      ) {
        return NextResponse.json(
          { error: "Invalid share token or login required." },
          { status: 401 },
        );
      }

      const { searchParams } = new URL(request.url);
      const rawFolderId =
        searchParams.get("folderId") || process.env.NEXT_PUBLIC_ROOT_FOLDER_ID;

      let folderId = "";
      if (rawFolderId) {
        folderId = decodeURIComponent(rawFolderId)
          .split("&")[0]
          .split("?")[0]
          .trim();
      }

      const userRole = session?.user?.role;
      const userEmail = session?.user?.email;

      const pageToken = searchParams.get("pageToken");
      // Skipping the cache costs Drive quota, so visitors cannot ask for it.
      const forceRefresh =
        searchParams.get("refresh") === "true" &&
        (userRole === "ADMIN" || userRole === "EDITOR");

      if (!folderId || folderId === "undefined") {
        return NextResponse.json(
          { error: "Folder ID tidak ditemukan." },
          { status: 400 },
        );
      }

      const normalizedFolderId = folderId.startsWith("local-storage:")
        ? normalizeLocalStorageId(folderId)
        : folderId;

      if (normalizedFolderId === null) {
        return NextResponse.json(
          { error: ERROR_MESSAGES.INVALID_FILE_ID },
          { status: 400 },
        );
      }
      folderId = normalizedFolderId;

      const canSeeAll = userRole === "ADMIN";
      const isLocalStorage = folderId.startsWith("local-storage:");

      // A valid local unlock cookie grants the local-storage root, but not
      // individual protected local folders underneath it.
      let localTokens: string[] = [];
      if (isLocalStorage && !canSeeAll) {
        const { checkLocalStorageAccess } = await import("@/lib/auth");
        if (await checkLocalStorageAccess(request)) {
          localTokens = ["local-storage:"];
        }
      }

      // A share link opens the shared folder (and below) for this request.
      const shareTokens = await shareGrantTokens(
        searchParams.get("share_token"),
        session,
      );
      const isRestricted = await isAccessRestricted(
        folderId,
        [...localTokens, ...shareTokens],
        userEmail,
      );

      if (!canSeeAll && isRestricted) {
        const authHeader = request.headers.get("Authorization");
        const token = authHeader?.split(" ")[1];

        let accessGranted = false;
        if (token) {
          try {
            const secret = new TextEncoder().encode(
              process.env.SHARE_SECRET_KEY!,
            );
            const { payload } = await jwtVerify(token, secret);
            const authorizedFolderId = payload.folderId as string;

            if (authorizedFolderId) {
              const stillRestricted = await isAccessRestricted(
                folderId,
                [...localTokens, ...shareTokens, authorizedFolderId],
                userEmail,
              );
              if (!stillRestricted) {
                accessGranted = true;
              }
            }
          } catch (e) {
            logger.error({ err: e }, "[Files API] Token verification failed");
          }
        }

        if (!accessGranted) {
          if (isLocalStorage && localTokens.length === 0) {
            return NextResponse.json(
              {
                error: "Autentikasi Local Storage diperlukan",
                isLocalAuthNeeded: true,
              },
              { status: 401 },
            );
          }
          return NextResponse.json(
            {
              error: "Authentication required for this folder.",
              protected: true,
              folderId: folderId,
            },
            { status: 401 },
          );
        }
      }

      const [driveResponse, protectedFolderIds] = await Promise.all([
        listAllFiles({
          folderId,
          pageToken: pageToken || undefined,
          pageSize: 50,
          useCache: !forceRefresh,
        }),
        getProtectedFolderIdsCached(),
      ]);

      const protectedFolderMap: Record<string, boolean> = {};
      protectedFolderIds.forEach((id) => {
        protectedFolderMap[id] = true;
      });

      let filteredFiles: ZeeFile[];

      if (canSeeAll) {
        filteredFiles = driveResponse.files;
      } else {
        const privateFoldersToCheck = driveResponse.files.filter((f: ZeeFile) =>
          isPrivateFolder(f.id),
        );
        const accessMap =
          userEmail && privateFoldersToCheck.length > 0
            ? await import("@/lib/auth").then((m) =>
                m.hasUserAccessBatch(
                  userEmail,
                  privateFoldersToCheck.map((f: ZeeFile) => f.id),
                ),
              )
            : {};

        filteredFiles = driveResponse.files.filter((file: ZeeFile) => {
          const isPriv = isPrivateFolder(file.id);
          const isProt = !!protectedFolderMap[file.id];

          if (!isPriv) return true;

          if (accessMap[file.id]) return true;

          if (isProt) return true;

          return false;
        });
      }

      const processedFiles = filteredFiles.map((file) => {
        const fileId = file.id as string;
        const isProt = !!protectedFolderMap[fileId];
        const isPriv = isPrivateFolder(fileId);

        return {
          ...file,
          isFolder: file.mimeType === "application/vnd.google-apps.folder",
          isProtected: (isProt || isPriv) && !canSeeAll,
        };
      });

      const responseData = {
        files: processedFiles,
        nextPageToken: driveResponse.nextPageToken,
      };

      import("@/lib/activityLogger").then((m) => {
        m.logActivity("SHARE_LINK_ACCESSED", {
          itemName: "Folder View",
          itemId: folderId,
          userEmail: session?.user?.email || "Guest",
          status: "success",
        });
      });

      return NextResponse.json(responseData, {
        headers: {
          "Cache-Control": "private, max-age=60, stale-while-revalidate=600",
        },
      });
    } catch (error: unknown) {
      const requestError =
        error instanceof RequestError
          ? error
          : new RequestError(getErrorMessage(error), {
              cause: error,
            });

      if (!requestError.isProtected) {
        logger.error({ err: error });
      }

      return NextResponse.json(
        {
          error: requestError.message,
          protected: requestError.isProtected,
          folderId: requestError.folderId,
        },
        {
          status: requestError.status || (requestError.isProtected ? 401 : 500),
        },
      );
    }
  },
  { includeSession: true, rateLimit: false },
);
