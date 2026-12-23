export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { getAccessToken } from "@/lib/drive";
import { invalidateFolderCache } from "@/lib/cache";
import { logActivity } from "@/lib/activityLogger";
import { getErrorMessage } from "@/lib/errors";
import { isDriveId } from "@/lib/drive/ids";

export const PATCH = createAdminRoute(async ({ request, session }) => {
  try {
    const formData = await request.formData();
    const file = formData.get("file") as File;
    const fileId = formData.get("fileId") as string;
    const parentId = formData.get("parentId") as string;

    if (!file || !isDriveId(fileId)) {
      return NextResponse.json(
        { error: "Missing file or fileId" },
        { status: 400 },
      );
    }

    const accessToken = await getAccessToken();
    const buffer = await file.arrayBuffer();

    const response = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media&supportsAllDrives=true`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": file.type,
        },
        body: buffer,
      },
    );

    if (!response.ok) throw new Error("Failed to update media");

    const data = await response.json();
    void logActivity("FILE_UPDATED", {
      itemName: data.name,
      itemId: fileId,
      userEmail: session?.user?.email,
      status: "success",
    });

    if (parentId) {
      await invalidateFolderCache(parentId);
    }
    await invalidateFolderCache(fileId);

    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    const message = getErrorMessage(error, "Unknown error");
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
