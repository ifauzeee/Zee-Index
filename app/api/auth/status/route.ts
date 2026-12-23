import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { getCachedDriveHealth } from "@/lib/services/health-service";
import { createPublicRoute } from "@/lib/api-middleware";

export const dynamic = "force-dynamic";

export const GET = createPublicRoute(
  async () => {
    try {
      const driveHealth = await getCachedDriveHealth();

      return NextResponse.json({
        status: driveHealth.status,
        error: driveHealth.error,
        code: driveHealth.code,
      });
    } catch (error) {
      logger.error({ err: error }, "[Auth Status API] Error");
      return NextResponse.json(
        {
          status: "unhealthy",
          error: "Failed to check the authentication status.",
        },
        { status: 500 },
      );
    }
  },
  { rateLimit: false },
);
