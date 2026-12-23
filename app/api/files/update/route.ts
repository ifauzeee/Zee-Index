import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createEditorRoute } from "@/lib/api-middleware";
import { driveIdSchema } from "@/lib/drive/ids";
import { canModifyAll } from "@/lib/editor-access";
import { getAccessToken, getFileDetailsFromDrive } from "@/lib/drive";
import { z } from "zod";
import { invalidateFolderCache } from "@/lib/cache";
import { logActivity } from "@/lib/activityLogger";

const updateSchema = z.object({
  fileId: driveIdSchema,
  newContent: z.string(),
});

export const POST = createEditorRoute(
  async ({ request, body, session }) => {
    try {
      const { fileId, newContent } = body;

      if (!(await canModifyAll(request, session, [fileId]))) {
        return NextResponse.json({ error: "Access denied." }, { status: 403 });
      }
      const fileDetails = await getFileDetailsFromDrive(fileId);

      if (
        !fileDetails ||
        !fileDetails.parents ||
        fileDetails.parents.length === 0
      ) {
        throw new Error(
          "Tidak dapat menemukan file atau informasi folder induk.",
        );
      }
      const parentId = fileDetails.parents[0];

      const accessToken = await getAccessToken();
      const uploadUrl = `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media&supportsAllDrives=true`;

      const response = await fetch(uploadUrl, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": fileDetails.mimeType,
        },
        body: newContent,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(
          `Google Drive API Error: ${
            errorData.error?.message || "Gagal menyimpan perubahan."
          }`,
        );
      }

      void logActivity("FILE_UPDATED", {
        itemName: fileDetails.name,
        itemId: fileId,
        userEmail: session?.user?.email,
        status: "success",
      });
      await invalidateFolderCache(parentId);
      await invalidateFolderCache(fileId);
      const updatedFile = await response.json();
      return NextResponse.json({ success: true, file: updatedFile });
    } catch (error: unknown) {
      logger.error({ err: error }, "Update API Error");
      return NextResponse.json(
        { error: "Internal Server Error." },
        { status: 500 },
      );
    }
  },
  { bodySchema: updateSchema },
);
