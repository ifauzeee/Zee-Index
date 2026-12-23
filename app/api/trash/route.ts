import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import {
  listTrashedFiles,
  restoreTrash,
  deleteForever,
  type MutationResult,
} from "@/lib/drive";
import { logActivity, type ActivityType } from "@/lib/activityLogger";
import { invalidateFolderCache } from "@/lib/cache";
import { getAllowedRootIds } from "@/lib/securityUtils";
import { z } from "zod";
import { driveIdSchema } from "@/lib/drive/ids";

export const dynamic = "force-dynamic";

const trashActionSchema = z
  .object({
    fileId: driveIdSchema.optional(),
    fileIds: z.array(driveIdSchema).min(1).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.fileId && !value.fileIds) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "File ID or IDs are required",
      });
    }
  });

async function finish(
  { done, failed }: MutationResult,
  type: ActivityType,
  userEmail: string | null | undefined,
  failure: string,
) {
  const changed = new Set<string>();
  for (const file of done) {
    changed.add(file.id);
    file.parents?.forEach((id) => changed.add(id));
    void logActivity(type, {
      itemName: file.name ?? file.id,
      itemId: file.id,
      userEmail,
      status: "success",
    });
  }
  for (const id of changed) await invalidateFolderCache(id);

  if (failed.length > 0) {
    void logActivity(type, {
      itemName: failed.join(", "),
      userEmail,
      status: "failure",
      error: `${failure} (${failed.length})`,
    });
    return NextResponse.json({ error: failure, failed }, { status: 502 });
  }
  return NextResponse.json({ success: true });
}

export const GET = createAdminRoute(async () => {
  try {
    const files = await listTrashedFiles(await getAllowedRootIds());
    return NextResponse.json(files);
  } catch (error) {
    logger.error({ err: error }, "Trash GET Error");
    return NextResponse.json(
      { error: "Failed to fetch trash" },
      { status: 500 },
    );
  }
});

export const POST = createAdminRoute(
  async ({ body, session }) => {
    try {
      const idsToProcess = body.fileIds ?? body.fileId!;
      return await finish(
        await restoreTrash(idsToProcess),
        "RESTORE",
        session?.user?.email,
        "Failed to restore",
      );
    } catch (error) {
      logger.error({ err: error }, "Trash Restore Error");
      return NextResponse.json({ error: "Failed to restore" }, { status: 500 });
    }
  },
  { bodySchema: trashActionSchema },
);

export const DELETE = createAdminRoute(
  async ({ body, session }) => {
    try {
      const idsToProcess = body.fileIds ?? body.fileId!;
      return await finish(
        await deleteForever(idsToProcess),
        "DELETE_FOREVER",
        session?.user?.email,
        "Failed to delete",
      );
    } catch (error) {
      logger.error({ err: error }, "Trash Delete Error");
      return NextResponse.json({ error: "Failed to delete" }, { status: 500 });
    }
  },
  { bodySchema: trashActionSchema },
);
