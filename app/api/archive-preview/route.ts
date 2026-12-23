import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { createUserRoute } from "@/lib/api-middleware";
import { getAccessToken, getFileDetailsFromDrive } from "@/lib/drive";
import JSZip, { JSZipObject } from "jszip";
import { isAccessRestricted } from "@/lib/securityUtils";
import { ARCHIVE_PREVIEW_MAX_BYTES, ERROR_MESSAGES } from "@/lib/constants";

import { getErrorMessage } from "@/lib/errors";
interface JSZipFileWithData extends JSZipObject {
  _data: {
    uncompressedSize: number;
  };
}

export const dynamic = "force-dynamic";

export const GET = createUserRoute(async ({ request, session }) => {
  const { searchParams } = new URL(request.url);
  const fileId = searchParams.get("fileId");

  if (!fileId) {
    return NextResponse.json(
      { error: "Missing fileId parameter." },
      { status: 400 },
    );
  }

  if (!/^[a-zA-Z0-9_-]+$/.test(fileId)) {
    return NextResponse.json(
      { error: ERROR_MESSAGES.INVALID_FILE_ID },
      { status: 400 },
    );
  }

  const isRestricted = await isAccessRestricted(fileId, [], session.user.email);
  if (isRestricted) {
    return apiError("ACCESS_DENIED", 403);
  }

  const fileDetails = await getFileDetailsFromDrive(fileId);
  if (!fileDetails) {
    return apiError("FILE_NOT_FOUND", 404);
  }

  if (Number(fileDetails.size) > ARCHIVE_PREVIEW_MAX_BYTES) {
    return apiError("ARCHIVE_TOO_LARGE", 413);
  }

  try {
    const accessToken = await getAccessToken();
    const driveUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`;
    const fileResponse = await fetch(driveUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!fileResponse.ok) {
      return NextResponse.json(
        { error: "Failed to download the file from Google Drive." },
        { status: fileResponse.status },
      );
    }

    const fileBuffer = await fileResponse.arrayBuffer();
    const zip = await JSZip.loadAsync(fileBuffer);

    const content = Object.values(zip.files).map((file) => ({
      name: file.name,
      size: file.dir ? 0 : (file as JSZipFileWithData)._data.uncompressedSize,
      isFolder: file.dir,
    }));

    return NextResponse.json(content);
  } catch (error: unknown) {
    const errorMessage = getErrorMessage(error, "Unknown error");
    logger.error({ err: errorMessage }, "Archive Preview API Error");
    return NextResponse.json(
      { error: "Failed to read the archive." },
      { status: 500 },
    );
  }
});
