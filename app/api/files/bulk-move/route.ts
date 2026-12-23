import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { getAccessToken } from "@/lib/drive";
import { z } from "zod";
import { logActivity } from "@/lib/activityLogger";
import { invalidateFolderCache } from "@/lib/cache";
import { createEditorRoute } from "@/lib/api-middleware";
import { driveIdSchema } from "@/lib/drive/ids";
import { canModifyAll } from "@/lib/editor-access";
const moveSchema = z.object({
  fileIds: z.array(driveIdSchema).min(1),
  currentParentId: driveIdSchema,
  newParentId: driveIdSchema,
});
export const POST = createEditorRoute(
  async ({ request, body, session }) => {
    try {
      const { fileIds, currentParentId, newParentId } = body;

      if (
        !(await canModifyAll(request, session, [
          ...fileIds,
          currentParentId,
          newParentId,
        ]))
      ) {
        return apiError("ACCESS_DENIED", 403);
      }

      if (currentParentId === newParentId) {
        return NextResponse.json({
          success: true,
          message: "The items are already in that folder.",
        });
      }

      const accessToken = await getAccessToken();

      const batch = fileIds.map((fileId) => {
        const query = new URLSearchParams({
          addParents: newParentId,
          removeParents: currentParentId,
          supportsAllDrives: "true",
        });
        const driveUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?${query}`;
        return fetch(driveUrl, {
          method: "PATCH",
          headers: { Authorization: `Bearer ${accessToken}` },
        });
      });

      const results = await Promise.all(batch);
      const failedMoves = results.filter((res) => !res.ok);

      if (failedMoves.length < fileIds.length) {
        await invalidateFolderCache(currentParentId);
        await invalidateFolderCache(newParentId);
        for (const fileId of fileIds) {
          await invalidateFolderCache(fileId);
        }
      }

      void logActivity("MOVE", {
        itemName: `${fileIds.length} files/folders`,
        userEmail: session?.user?.email,
        destinationFolder: newParentId,
        status: failedMoves.length > 0 ? "failure" : "success",
        error:
          failedMoves.length > 0
            ? `Failed to move ${failedMoves.length} item(s).`
            : undefined,
      });

      if (failedMoves.length > 0) {
        return NextResponse.json(
          {
            success: false,
            failed: failedMoves.length,
            message: `Moved ${fileIds.length - failedMoves.length} item(s), ${failedMoves.length} failed.`,
          },
          { status: 207 },
        );
      }

      return NextResponse.json({
        success: true,
        message: `Moved ${fileIds.length} item(s).`,
      });
    } catch (error: unknown) {
      logger.error({ err: error }, "Bulk Move API Error");
      return NextResponse.json(
        { error: "Internal Server Error." },
        { status: 500 },
      );
    }
  },
  { bodySchema: moveSchema },
);
