import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { createAdminRoute } from "@/lib/api-middleware";
import { db } from "@/lib/db";
import { shareRevokeRequestSchema } from "@/lib/link-payloads";

export const POST = createAdminRoute(
  async ({ body }) => {
    try {
      const { count } = await db.shareLink.updateMany({
        where: { jti: body.jti },
        data: { revokedAt: new Date() },
      });
      if (count === 0) {
        return apiError("SHARE_NOT_FOUND", 404);
      }

      return NextResponse.json({
        success: true,
        message: "Share link revoked.",
      });
    } catch (error) {
      logger.error({ err: error }, "Error revoking share link");
      return NextResponse.json(
        { error: "Failed to revoke the share link." },
        { status: 500 },
      );
    }
  },
  { bodySchema: shareRevokeRequestSchema },
);
