import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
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
        return NextResponse.json(
          { error: "Tautan berbagi tidak ditemukan." },
          { status: 404 },
        );
      }

      return NextResponse.json({
        success: true,
        message: "Tautan berhasil dibatalkan.",
      });
    } catch (error) {
      logger.error({ err: error }, "Error revoking share link");
      return NextResponse.json(
        { error: "Gagal membatalkan tautan." },
        { status: 500 },
      );
    }
  },
  { bodySchema: shareRevokeRequestSchema },
);
