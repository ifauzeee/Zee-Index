import { logger } from "@/lib/logger";

import { getErrorMessage } from "@/lib/errors";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { moveToTrash } from "@/lib/drive";
import { removeIndexedFile } from "@/lib/search-index";
import { z } from "zod";
import { logActivity } from "@/lib/activityLogger";
import { invalidateFolderCache } from "@/lib/cache";
import { driveIdSchema } from "@/lib/drive/ids";
const deleteSchema = z.object({
  fileIds: z.array(driveIdSchema).min(1),
  parentId: z.string().min(1),
});

export const POST = createAdminRoute(
  async ({ body, session }) => {
    try {
      const { fileIds, parentId } = body;
      const { done, failed: failedDeletes } = await moveToTrash(fileIds);

      if (done.length > 0) {
        for (const { id } of done) {
          await removeIndexedFile(id);
          await invalidateFolderCache(id);
        }
        await invalidateFolderCache(parentId);
      }

      void logActivity("DELETE", {
        itemName: `${fileIds.length} files/folders`,
        userEmail: session?.user?.email,
        status: failedDeletes.length > 0 ? "failure" : "success",
        error:
          failedDeletes.length > 0
            ? `Failed to delete ${failedDeletes.length} item(s).`
            : undefined,
      });

      if (failedDeletes.length > 0) {
        logger.error(`Failed to delete ${failedDeletes.length} item(s).`);
        return NextResponse.json(
          {
            success: false,
            message: `Deleted ${fileIds.length - failedDeletes.length} item(s), ${failedDeletes.length} failed.`,
          },
          { status: 207 },
        );
      }

      return NextResponse.json({
        success: true,
        message: `Deleted ${fileIds.length} item(s).`,
      });
    } catch (error: unknown) {
      const errorMessage = getErrorMessage(error, "Unknown error");
      logger.error({ err: errorMessage }, "Bulk Delete API Error");
      return NextResponse.json(
        { error: "Internal Server Error." },
        { status: 500 },
      );
    }
  },
  { bodySchema: deleteSchema },
);
