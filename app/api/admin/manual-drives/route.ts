import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { createAdminRoute } from "@/lib/api-middleware";
import { kv } from "@/lib/kv";
import bcrypt from "bcryptjs";

import { db } from "@/lib/db";
import {
  durableDb,
  isUniqueViolation,
  listManualDrives,
} from "@/lib/durable-data";
import { invalidateProtectedFolderCache } from "@/lib/securityUtils";
import {
  manualDriveCreateSchema,
  manualDriveDeleteSchema,
} from "@/lib/manual-drives";

export const dynamic = "force-dynamic";

export const GET = createAdminRoute(async () => {
  try {
    return NextResponse.json(await listManualDrives());
  } catch (error) {
    logger.error({ err: error }, "Failed to fetch manual drives");
    return NextResponse.json(
      { error: "Failed to fetch data." },
      { status: 500 },
    );
  }
});

export const POST = createAdminRoute(
  async ({ body }) => {
    try {
      const { id, name, password } = body;
      await durableDb();

      const hashedPassword = password ? await bcrypt.hash(password, 10) : null;
      // Together, so that a drive meant to be locked is never listed open.
      await db.$transaction(async (tx) => {
        await tx.manualDrive.create({
          data: { id, name, isProtected: !!hashedPassword },
        });
        if (hashedPassword) {
          await tx.protectedFolder.upsert({
            where: { folderId: id },
            update: { password: hashedPassword },
            create: { folderId: id, password: hashedPassword },
          });
        }
      });
      if (hashedPassword) await invalidateProtectedFolderCache();

      await kv.del(`zee-index:folder-path-v7:${id}`);

      return NextResponse.json({
        success: true,
        drives: await listManualDrives(),
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return apiError("MANUAL_DRIVE_EXISTS", 400);
      }
      logger.error({ err: error }, "Failed to create manual drive");
      return NextResponse.json(
        { error: "Internal Server Error" },
        { status: 500 },
      );
    }
  },
  { bodySchema: manualDriveCreateSchema },
);

export const DELETE = createAdminRoute(
  async ({ body }) => {
    try {
      const { id } = body;

      await durableDb();
      // Unlike delete, deleteMany accepts a missing row but still throws
      // when the database fails.
      await db.$transaction([
        db.manualDrive.deleteMany({ where: { id } }),
        db.protectedFolder.deleteMany({ where: { folderId: id } }),
      ]);
      await invalidateProtectedFolderCache();

      await kv.del(`zee-index:folder-path-v7:${id}`);

      return NextResponse.json({
        success: true,
        drives: await listManualDrives(),
      });
    } catch (error) {
      logger.error({ err: error }, "Failed to delete manual drive");
      return NextResponse.json(
        { error: "Failed to delete the drive." },
        { status: 500 },
      );
    }
  },
  { bodySchema: manualDriveDeleteSchema },
);
