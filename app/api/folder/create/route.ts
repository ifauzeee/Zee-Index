import { logger } from "@/lib/logger";

import { getErrorMessage } from "@/lib/errors";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createEditorRoute } from "@/lib/api-middleware";
import { getAccessToken } from "@/lib/drive";
import { z } from "zod";
import { logActivity } from "@/lib/activityLogger";
import { kv } from "@/lib/kv";
import { invalidateFolderCache } from "@/lib/cache";
import { getActiveProvider, isProviderId } from "@/lib/storage/providers";
import { createLocalFolder, LocalChunkRequestError } from "@/lib/storage/local";
import { canModifyAll } from "@/lib/editor-access";
import { stripHtmlTags } from "@/lib/sanitize";

const createFolderSchema = z.object({
  folderName: z
    .string()
    .min(1, { message: "Nama folder tidak boleh kosong." })
    .transform((val) => stripHtmlTags(val)),
  parentId: z.string().min(1, { message: "Folder induk diperlukan." }),
});

export const POST = createEditorRoute(
  async ({ request, body, session }) => {
    try {
      const { folderName, parentId } = body;

      if (!(await canModifyAll(request, session, [parentId]))) {
        return NextResponse.json({ error: "Access denied." }, { status: 403 });
      }

      const provider = getActiveProvider();
      const isLocal = parentId.startsWith("local-storage:");
      if (isLocal || (provider && isProviderId(parentId))) {
        if (!isLocal && !provider?.createFolder) {
          return NextResponse.json(
            {
              error: "Pembuatan folder tidak didukung oleh penyimpanan aktif.",
            },
            { status: 400 },
          );
        }
        const file = isLocal
          ? await createLocalFolder(
              parentId.slice("local-storage:".length),
              folderName,
            )
          : await provider!.createFolder!(parentId, folderName);
        if (!file) {
          throw new Error("Gagal membuat folder di penyimpanan aktif.");
        }
        await invalidateFolderCache(parentId);
        void logActivity("FOLDER_CREATED", {
          itemName: file.name,
          itemId: file.id,
          userEmail: session.user.email,
          status: "success",
          metadata: { parentId },
        });
        return NextResponse.json(file, { status: 200 });
      }

      const accessToken = await getAccessToken();

      const fileMetadata = {
        name: folderName,
        mimeType: "application/vnd.google-apps.folder",
        parents: [parentId],
      };

      const response = await fetch(
        "https://www.googleapis.com/drive/v3/files?supportsAllDrives=true",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(fileMetadata),
        },
      );

      const data = await response.json();
      if (!response.ok) {
        void logActivity("FOLDER_CREATED", {
          itemName: folderName,
          userEmail: session.user.email,
          status: "failure",
          error: data.error?.message || "Gagal membuat folder di Google Drive.",
        });
        throw new Error(
          data.error?.message || "Gagal membuat folder di Google Drive.",
        );
      }

      await invalidateFolderCache(parentId);

      const rootFolderId = process.env.NEXT_PUBLIC_ROOT_FOLDER_ID;
      if (rootFolderId) {
        await kv.del(`zee-index:folder-tree:${rootFolderId}`);
      }

      void logActivity("FOLDER_CREATED", {
        itemName: folderName,
        userEmail: session.user.email,
        status: "success",
      });

      return NextResponse.json(data, { status: 200 });
    } catch (error: unknown) {
      if (error instanceof LocalChunkRequestError) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      const errorMessage = getErrorMessage(
        error,
        "Terjadi kesalahan tidak dikenal.",
      );
      logger.error({ err: error }, "Create Folder API Error");
      return NextResponse.json(
        { error: errorMessage || "Internal Server Error." },
        { status: 500 },
      );
    }
  },
  { bodySchema: createFolderSchema },
);
