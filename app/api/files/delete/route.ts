import { logger } from "@/lib/logger";

import { getErrorMessage } from "@/lib/errors";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getAccessToken, getFileDetailsFromDrive } from "@/lib/drive";
import { deleteLocalFile } from "@/lib/storage/local";
import { getActiveProvider, isProviderId } from "@/lib/storage/providers";
import { z } from "zod";
import { logActivity } from "@/lib/activityLogger";
import { invalidateFolderCache } from "@/lib/cache";
import { createAdminRoute } from "@/lib/api-middleware";
const deleteSchema = z.object({
  fileId: z.string().min(1),
});

export const POST = createAdminRoute(
  async ({ body, session }) => {
    let fileDetails: { name?: string; parents?: string[] } | null = null;
    try {
      const { fileId } = body;

      if (isProviderId(fileId)) {
        const provider = getActiveProvider();
        const parts = fileId.split("/").filter(Boolean);
        const fileName = parts.pop() || fileId;
        const parentId = parts.length > 0 ? parts.join("/") : "";

        if (!provider) {
          throw new Error("Tidak ada storage provider aktif.");
        }

        const deleted = await provider.deleteFile(fileId);
        if (!deleted) {
          throw new Error(`Gagal menghapus file dari ${provider.source}.`);
        }

        void logActivity("DELETE", {
          itemName: fileName,
          userEmail: session?.user?.email,
          status: "success",
        });

        if (parentId) {
          await invalidateFolderCache(parentId);
        } else {
          await invalidateFolderCache(provider.rootId);
        }

        return NextResponse.json({ success: true });
      }

      if (fileId.startsWith("local-storage:")) {
        const localPath = fileId.replace("local-storage:", "");
        await deleteLocalFile(localPath);

        void logActivity("DELETE", {
          itemName: localPath,
          userEmail: session?.user?.email,
          status: "success",
        });

        const parts = localPath.split("/").filter(Boolean);
        if (parts.length > 1) {
          parts.pop();
          await invalidateFolderCache(`local-storage:${parts.join("/")}`);
        } else {
          await invalidateFolderCache("local-storage:");
        }
        await invalidateFolderCache(fileId);

        return NextResponse.json({ success: true });
      }

      fileDetails = await getFileDetailsFromDrive(fileId);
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
      const driveUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?supportsAllDrives=true`;

      const response = await fetch(driveUrl, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (response.status !== 204) {
        try {
          const errorData = await response.json();
          throw new Error(
            `Google Drive API Error: ${
              errorData.error?.message || "Gagal menghapus file."
            }`,
          );
        } catch {
          throw new Error(`Google Drive API Error: Status ${response.status}`);
        }
      }

      void logActivity("DELETE", {
        itemName: fileDetails?.name,
        userEmail: session?.user?.email,
        status: "success",
      });

      await invalidateFolderCache(parentId);
      await invalidateFolderCache(fileId);

      return NextResponse.json({ success: true });
    } catch (error: unknown) {
      const errorMessage = getErrorMessage(
        error,
        "Terjadi kesalahan tidak dikenal.",
      );
      void logActivity("DELETE", {
        itemName: fileDetails?.name || "Unknown",
        userEmail: session?.user?.email,
        status: "failure",
        error: errorMessage,
      });
      logger.error({ err: errorMessage }, "Delete API Error");
      return NextResponse.json(
        { error: "Internal Server Error.", details: errorMessage },
        { status: 500 },
      );
    }
  },
  { bodySchema: deleteSchema },
);
