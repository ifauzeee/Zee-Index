import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { createUserRoute } from "@/lib/api-middleware";
import { disableTwoFactor, getTwoFactorState } from "@/lib/credentials";
import { verifySecondFactor } from "@/lib/totp";
import { z } from "zod";

export const dynamic = "force-dynamic";

const disable2faSchema = z.object({
  token: z.string().min(1, "The verification code is required."),
});

export const POST = createUserRoute(
  async ({ session, body }) => {
    // The AUTH limit is applied by the route wrapper (rateLimit option).
    try {
      // requireEmail guarantees an email on the session.
      const userEmail = session.user.email!;
      const { secret } = await getTwoFactorState(userEmail);
      if (!secret) {
        return apiError("TWO_FACTOR_NOT_CONFIGURED", 400);
      }

      const isValid = await verifySecondFactor(userEmail, body.token, secret);
      if (!isValid) {
        return apiError("TWO_FACTOR_INVALID_CODE", 400);
      }

      await disableTwoFactor(userEmail);

      return NextResponse.json({
        success: true,
        message: "2FA disabled.",
      });
    } catch (error) {
      logger.error({ err: error }, "2FA Disable Error");
      return NextResponse.json(
        { error: "Failed to disable 2FA." },
        { status: 500 },
      );
    }
  },
  { requireEmail: true, rateLimit: "AUTH", bodySchema: disable2faSchema },
);
