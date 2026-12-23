import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { createUserRoute } from "@/lib/api-middleware";
import { kv } from "@/lib/kv";
import { checkRateLimit } from "@/lib/ratelimit";
import { getTwoFactorState } from "@/lib/credentials";
import { verifySecondFactor } from "@/lib/totp";
import { z } from "zod";
import { getToken } from "next-auth/jwt";

const verifyLoginSchema = z.object({
  token: z.string().min(1, "The verification code is required."),
});

export const POST = createUserRoute(
  async ({ request, session, body }) => {
    const { success } = await checkRateLimit(request, "AUTH");
    if (!success) {
      return apiError("RATE_LIMITED", 429);
    }

    try {
      const { token } = body;
      // requireEmail guarantees an email on the session.
      const userEmail = session.user.email!;

      // Per-account limit so a distributed attacker cannot spend the whole IP
      // budget on one victim's account.
      const perAccount = await checkRateLimit(
        request,
        "AUTH",
        `2fa:${userEmail}`,
      );
      if (!perAccount.success) {
        return apiError("RATE_LIMITED", 429);
      }

      const nextAuthToken = await getToken({
        req: request,
        secret: process.env.NEXTAUTH_SECRET,
        cookieName: "authjs.session-token",
        // Match the rule auth.ts uses to write the cookie, not NODE_ENV:
        // a production HTTP/LAN deployment writes a non-secure cookie, so
        // reading with secureCookie:true would look for the __Secure- name
        // that was never set and lock 2FA users out.
        secureCookie: process.env.NEXTAUTH_URL?.startsWith("https://") ?? false,
      });

      if (
        !nextAuthToken ||
        !nextAuthToken.twoFactorRequired ||
        !nextAuthToken.sessionId
      ) {
        return apiError("TWO_FACTOR_NOT_REQUIRED", 400);
      }

      const { secret } = await getTwoFactorState(userEmail);
      if (!secret) {
        return apiError("TWO_FACTOR_NOT_CONFIGURED", 400);
      }

      const isValid = await verifySecondFactor(userEmail, token, secret);
      if (!isValid) {
        return apiError("TWO_FACTOR_INVALID_CODE", 400);
      }

      await kv.set(`2fa_passed:${nextAuthToken.sessionId}`, true, { ex: 300 });

      return NextResponse.json({
        success: true,
        message: "2FA code verified.",
      });
    } catch (error) {
      logger.error({ err: error }, "2FA Login Verify Error");
      return NextResponse.json(
        { error: "Failed to verify the 2FA code." },
        { status: 500 },
      );
    }
  },
  {
    requireEmail: true,
    rateLimit: false,
    bodySchema: verifyLoginSchema,
    allowPending2FA: true,
  },
);
