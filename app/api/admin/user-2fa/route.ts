import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminRoute } from "@/lib/api-middleware";
import { logActivity } from "@/lib/activityLogger";
import { disableTwoFactor, getTwoFactorState } from "@/lib/credentials";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  email: z
    .string()
    .email("Email parameter is required")
    .transform((v) => v.toLowerCase().trim()),
});

/** Turn off 2FA for a user who lost both their device and recovery codes. */
export const DELETE = createAdminRoute(
  async ({ query, session }) => {
    try {
      const { enabled } = await getTwoFactorState(query.email);
      if (!enabled) {
        return NextResponse.json(
          { error: "2FA is not enabled for this user." },
          { status: 404 },
        );
      }

      await disableTwoFactor(query.email);
      void logActivity("2FA_DISABLED", {
        userEmail: session.user.email,
        userRole: "ADMIN",
        targetUser: query.email,
        status: "success",
      });
      return NextResponse.json({ success: true });
    } catch (error) {
      logger.error({ err: error }, "Failed to reset 2FA");
      return NextResponse.json(
        { error: "Failed to reset 2FA" },
        { status: 500 },
      );
    }
  },
  { querySchema },
);
