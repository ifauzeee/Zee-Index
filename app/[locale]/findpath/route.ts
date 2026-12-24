import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/drive/auth";
import { fetchMetadata } from "@/lib/drive/fetchers";
import { getRootFolderId } from "@/lib/config";
import { MIME_TYPES } from "@/lib/constants";
import { getVerifiedSession } from "@/lib/verified-session";
import { getViewerRestriction } from "@/lib/viewer-access";
import { logger } from "@/lib/logger";
import { getServerBaseUrl } from "@/lib/base-url";

export async function GET(request: NextRequest) {
  const home = new URL("/", getServerBaseUrl(request.url));
  const { searchParams } = request.nextUrl;
  const rawId = searchParams.get("id") ?? "";
  // Older links carry "&view=true" inside the encoded id.
  const shouldView =
    searchParams.get("view") === "true" || rawId.includes("view=true");
  const fileId = rawId.split("&")[0].split("?")[0].trim();

  if (!fileId) return NextResponse.redirect(home);

  try {
    let file = await fetchMetadata(fileId, await getAccessToken());
    if (
      file?.mimeType === MIME_TYPES.SHORTCUT &&
      file.shortcutDetails?.targetId
    ) {
      file =
        (await fetchMetadata(
          file.shortcutDetails.targetId,
          await getAccessToken(),
        )) ?? file;
    }

    if (!file || file.trashed) return NextResponse.redirect(home);

    // A file URL carries the file name and parent id, so only someone who may
    // open the file gets it. A folder URL holds nothing but the id, and the
    // folder page itself asks for the password.
    const isFolder = file.mimeType === "application/vnd.google-apps.folder";
    const idsToCheck = new Set([fileId, file.id]);
    if (isFolder) idsToCheck.delete(file.id);
    const isRestricted = await getViewerRestriction(await getVerifiedSession());
    for (const id of idsToCheck) {
      if (await isRestricted(id)) return NextResponse.redirect(home);
    }

    let destinationPath = `/folder/${file.id}`;
    if (!isFolder) {
      const parentId = file.parents?.[0] || (await getRootFolderId()) || "root";
      const slug = encodeURIComponent(
        (file.name || "view").replace(/\s+/g, "-").toLowerCase(),
      );
      destinationPath = `/folder/${parentId}/file/${file.id}/${slug}`;
    }

    const destinationUrl = new URL(
      destinationPath,
      getServerBaseUrl(request.url),
    );
    if (shouldView) destinationUrl.searchParams.set("view", "true");
    return NextResponse.redirect(destinationUrl);
  } catch (error) {
    logger.error({ err: error }, "FindPath error");
    return NextResponse.redirect(home);
  }
}
