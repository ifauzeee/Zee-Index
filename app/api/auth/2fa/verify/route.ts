import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createUserRoute } from "@/lib/api-middleware";
import { verify } from "otplib";
import { kv } from "@/lib/kv";
import { enableTwoFactor, getTwoFactorState } from "@/lib/credentials";
import { z } from "zod";

const verifyTwoFactorSchema = z.object({
  token: z.string().min(1, "Kode verifikasi tidak valid."),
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
        return NextResponse.json(
          { error: "2FA sudah aktif. Nonaktifkan dulu untuk menggantinya." },
          { status: 409 },
        );
      }

      const pending = await kv.get<{
        secret: string;
        recoveryCodeHashes: string[];
      }>(`2fa:secret:temp:${userEmail}`);
      if (!pending?.secret) {
        return NextResponse.json(
          { error: "Sesi pembuatan 2FA telah kedaluwarsa." },
          { status: 400 },
        );
      }

      const { valid } = await verify({ secret: pending.secret, token });
      if (!valid) {
        return NextResponse.json(
          { error: "Kode verifikasi tidak valid." },
          { status: 400 },
        );
      }

      await enableTwoFactor(
        userEmail,
        pending.secret,
        pending.recoveryCodeHashes,
      );
      await kv.del(`2fa:secret:temp:${userEmail}`);

      return NextResponse.json({
        success: true,
        message: "2FA berhasil diaktifkan.",
      });
    } catch (error) {
      logger.error({ err: error }, "2FA Verify Error");
      return NextResponse.json(
        { error: "Gagal memverifikasi kode 2FA." },
        { status: 500 },
      );
    }
  },
  { requireEmail: true, rateLimit: "AUTH", bodySchema: verifyTwoFactorSchema },
);
