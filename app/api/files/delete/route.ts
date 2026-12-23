import { logger } from "@/lib/logger";

import { getErrorMessage } from "@/lib/errors";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { moveToTrash } from "@/lib/drive";
import { removeIndexedFile } from "@/lib/search-index";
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
    try {
      const { fileId } = body;

      if (isProviderId(fileId)) {
        const provider = getActiveProvider();
        const parts = fileId.split("/").filter(Boolean);
        const fileName = parts.pop() || fileId;
        const parentId = parts.length > 0 ? parts.join("/") : "";

        if (!provider) {
          throw new Error("No active storage provider.");
        }

        const deleted = await provider.deleteFile(fileId);
        if (!deleted) {
          throw new Error(`Failed to delete the file from ${provider.source}.`);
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

      const {
        done: [file],
      } = await moveToTrash(fileId);
      if (!file) throw new Error("Google Drive refused to delete the file.");

      void logActivity("DELETE", {
        itemName: file.name,
        itemId: file.id,
        userEmail: session?.user?.email,
        status: "success",
      });

      await removeIndexedFile(fileId);
      for (const id of [fileId, ...(file.parents ?? [])]) {
        await invalidateFolderCache(id);
      }

      return NextResponse.json({ success: true });
    } catch (error: unknown) {
      const errorMessage = getErrorMessage(error, "Unknown error");
      void logActivity("DELETE", {
        itemName: body.fileId,
        userEmail: session?.user?.email,
        status: "failure",
        error: errorMessage,
      });
      logger.error({ err: errorMessage }, "Delete API Error");
      return NextResponse.json(
        { error: "Internal Server Error." },
        { status: 500 },
      );
    }
  },
  { bodySchema: deleteSchema },
);
