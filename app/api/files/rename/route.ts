import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { getAccessToken, getFileDetailsFromDrive } from "@/lib/drive";
import { z } from "zod";
import { invalidateFolderCache } from "@/lib/cache";
import { logActivity } from "@/lib/activityLogger";
import { createEditorRoute } from "@/lib/api-middleware";
import { driveIdSchema } from "@/lib/drive/ids";
import { canModifyAll } from "@/lib/editor-access";
import { stripHtmlTags } from "@/lib/sanitize";

const renameSchema = z.object({
  fileId: driveIdSchema,
  newName: z
    .string()
    .min(1, { message: "The new name is required." })
    .transform((val) => stripHtmlTags(val)),
});
export const POST = createEditorRoute(
  async ({ request, body, session }) => {
    try {
      const { fileId, newName } = body;

      if (!(await canModifyAll(request, session, [fileId]))) {
        return apiError("ACCESS_DENIED", 403);
      }
      const fileDetails = await getFileDetailsFromDrive(fileId);

      if (
        !fileDetails ||
        !fileDetails.parents ||
        fileDetails.parents.length === 0
      ) {
        throw new Error("The file or its parent folder was not found.");
      }
      const parentId = fileDetails.parents[0];

      const accessToken = await getAccessToken();
      const driveUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?supportsAllDrives=true`;

      const response = await fetch(driveUrl, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: newName }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(
          `Google Drive API Error: ${
            errorData.error?.message || "Failed to rename the file."
          }`,
        );
      }

      await invalidateFolderCache(parentId);
      await invalidateFolderCache(fileId);
      const updatedFile = await response.json();

      void logActivity("RENAME", {
        itemName: `${fileDetails.name} → ${newName}`,
        itemId: fileId,
        userEmail: session?.user?.email,
        status: "success",
        metadata: { previousName: fileDetails.name, nextName: newName },
      });

      return NextResponse.json({ success: true, file: updatedFile });
    } catch (error: unknown) {
      logger.error({ err: error }, "Rename API Error");
      return NextResponse.json(
        { error: "Internal Server Error." },
        { status: 500 },
      );
    }
  },
  { bodySchema: renameSchema },
);
