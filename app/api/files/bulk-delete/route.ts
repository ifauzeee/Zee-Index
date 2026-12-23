import { logger } from "@/lib/logger";

import { getErrorMessage } from "@/lib/errors";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { getAccessToken } from "@/lib/drive";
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
      const accessToken = await getAccessToken();

      const batch = fileIds.map((fileId) => {
        return fetch(
          `https://www.googleapis.com/drive/v3/files/${fileId}?supportsAllDrives=true`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
      });

      const results = await Promise.all(batch);

      const failedDeletes = results.filter(
        (res) => !res.ok && res.status !== 204,
      );

      if (failedDeletes.length < fileIds.length) {
        await invalidateFolderCache(parentId);
      }

      void logActivity("DELETE", {
        itemName: `${fileIds.length} files/folders`,
        userEmail: session?.user?.email,
        status: failedDeletes.length > 0 ? "failure" : "success",
        error:
          failedDeletes.length > 0
            ? `${failedDeletes.length} item gagal dihapus.`
            : undefined,
      });

      if (failedDeletes.length > 0) {
        logger.error(`Gagal menghapus ${failedDeletes.length} item.`);
        return NextResponse.json(
          {
            success: false,
            message: `${
              fileIds.length - failedDeletes.length
            } item berhasil dihapus, ${failedDeletes.length} gagal.`,
          },
          { status: 207 },
        );
      }

      return NextResponse.json({
        success: true,
        message: `${fileIds.length} item berhasil dihapus.`,
      });
    } catch (error: unknown) {
      const errorMessage = getErrorMessage(
        error,
        "Terjadi kesalahan tidak dikenal.",
      );
      logger.error({ err: errorMessage }, "Bulk Delete API Error");
      return NextResponse.json(
        { error: "Internal Server Error.", details: errorMessage },
        { status: 500 },
      );
    }
  },
  { bodySchema: deleteSchema },
);
