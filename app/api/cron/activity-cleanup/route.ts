import { NextResponse } from "next/server";
import { createCronRoute } from "@/lib/api-middleware";
import { cleanupOldActivityLogs } from "@/lib/activity-cleanup";
import { db } from "@/lib/db";
import { getErrorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";

// Expired links stay listed for a while, so an admin can still extend one.
const KEEP_EXPIRED_MS = 30 * 24 * 60 * 60 * 1000;

export const GET = createCronRoute(async () => {
  try {
    const [deletedCount, { count: deletedShareLinks }] = await Promise.all([
      cleanupOldActivityLogs(),
      db.shareLink.deleteMany({
        where: { expiresAt: { lt: new Date(Date.now() - KEEP_EXPIRED_MS) } },
      }),
    ]);

    return NextResponse.json({
      success: true,
      deletedCount,
      deletedShareLinks,
      message: `Cleaned up ${deletedCount} old activity log entries and ${deletedShareLinks} expired share links.`,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: getErrorMessage(error, "Unknown error"),
      },
      { status: 500 },
    );
  }
});
