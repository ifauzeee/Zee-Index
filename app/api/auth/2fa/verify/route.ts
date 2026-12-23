import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { createUserRoute } from "@/lib/api-middleware";
import { verify } from "otplib";
import { kv } from "@/lib/kv";
import { enableTwoFactor, getTwoFactorState } from "@/lib/credentials";
import { z } from "zod";

const verifyTwoFactorSchema = z.object({
  token: z.string().min(1, "The verification code is required."),
});

export const POST = createUserRoute(
  async ({ session, body }) => {
    // The AUTH limit is applied by the route wrapper (rateLimit option).
    try {
      const { token } = body;
      // requireEmail guarantees an email on the session.
      const userEmail = session.user.email!;

      // Replacing the device needs a code from the old one: disable first.
      if ((await getTwoFactorState(userEmail)).enabled) {
        return apiError("TWO_FACTOR_ALREADY_ENABLED", 409);
      }

      const pending = await kv.get<{
        secret: string;
        recoveryCodeHashes: string[];
      }>(`2fa:secret:temp:${userEmail}`);
      if (!pending?.secret) {
        return apiError("TWO_FACTOR_SETUP_EXPIRED", 400);
      }

      const { valid } = await verify({ secret: pending.secret, token });
      if (!valid) {
        return apiError("TWO_FACTOR_INVALID_CODE", 400);
      }

      await enableTwoFactor(
        userEmail,
        pending.secret,
        pending.recoveryCodeHashes,
      );
      await kv.del(`2fa:secret:temp:${userEmail}`);

      return NextResponse.json({
        success: true,
        message: "2FA enabled.",
      });
    } catch (error) {
      logger.error({ err: error }, "2FA Verify Error");
      return NextResponse.json(
        { error: "Failed to verify the 2FA code." },
        { status: 500 },
      );
    }
  },
  { requireEmail: true, rateLimit: "AUTH", bodySchema: verifyTwoFactorSchema },
);
