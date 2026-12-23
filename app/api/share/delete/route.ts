import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { db } from "@/lib/db";
import { shareDeleteRequestSchema } from "@/lib/link-payloads";

export const POST = createAdminRoute(
  async ({ body }) => {
    try {
      // Unlike delete, deleteMany accepts a missing row but still throws
      // when the database fails.
      await db.shareLink.deleteMany({ where: { jti: body.jti } });

      return NextResponse.json({
        success: true,
        message: "Share link revoked and deleted.",
      });
    } catch (error) {
      logger.error({ err: error }, "Error deleting share link");
      return NextResponse.json(
        { error: "Failed to delete the share link." },
        { status: 500 },
      );
    }
  },
  { bodySchema: shareDeleteRequestSchema },
);
