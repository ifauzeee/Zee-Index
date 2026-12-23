import { logger } from "@/lib/logger";

import { getErrorMessage } from "@/lib/errors";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { getAccessToken, getFileDetailsFromDrive } from "@/lib/drive";
import { z } from "zod";
import { invalidateFolderCache } from "@/lib/cache";
import { logActivity } from "@/lib/activityLogger";
import { driveIdSchema } from "@/lib/drive/ids";
const copySchema = z.object({
  fileId: driveIdSchema,
  destinationId: driveIdSchema.optional(),
  newName: z.string().optional(),
});

export const POST = createAdminRoute(
  async ({ body, session }) => {
    try {
      const { fileId, destinationId, newName } = body;
      const fileDetails = await getFileDetailsFromDrive(fileId);

      if (
        !fileDetails ||
        !fileDetails.parents ||
        fileDetails.parents.length === 0
      ) {
        throw new Error(
          "The original file or its parent folder was not found.",
        );
      }
      const targetParentId = destinationId || fileDetails.parents[0];

      const accessToken = await getAccessToken();
      const driveUrl = `https://www.googleapis.com/drive/v3/files/${fileId}/copy?supportsAllDrives=true`;

      const response = await fetch(driveUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          parents: [targetParentId],
          name: newName || `Copy of ${fileDetails.name}`,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(
          `Google Drive API Error: ${errorData.error?.message || "Failed to copy the file."}`,
        );
      }

      await invalidateFolderCache(targetParentId);
      const copiedFile = await response.json();

      void logActivity("COPY", {
        itemName: copiedFile.name || fileId,
        userEmail: session?.user?.email,
        status: "success",
      });

      return NextResponse.json({ success: true, file: copiedFile });
    } catch (error: unknown) {
      const errorMessage = getErrorMessage(error, "Unknown error");
      logger.error({ err: errorMessage }, "Copy API Error");
      return NextResponse.json(
        { error: "Internal Server Error." },
        { status: 500 },
      );
    }
  },
  { bodySchema: copySchema },
);
