import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import { getViewerRestriction } from "@/lib/viewer-access";
import { listManualDrives } from "@/lib/durable-data";

export const dynamic = "force-dynamic";

export const GET = createPublicRoute(
  async ({ session }) => {
    try {
      const drives = await listManualDrives();
      const isRestricted = await getViewerRestriction(session);
      const restricted = await Promise.all(
        drives.map((drive) => isRestricted(drive.id)),
      );
      return NextResponse.json(drives.filter((_, i) => !restricted[i]));
    } catch (error) {
      logger.error({ err: error }, "Public manual-drives fetch error");
      return NextResponse.json(
        { error: "Failed to fetch manual drives" },
        { status: 500 },
      );
    }
  },
  { rateLimit: "API", includeSession: true },
);
