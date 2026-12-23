import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createUserRoute } from "@/lib/api-middleware";
import { generateSecret, generateURI } from "otplib";
import qrcode from "qrcode";
import { kv } from "@/lib/kv";
import { generateRecoveryCodes, getTwoFactorState } from "@/lib/credentials";

export const POST = createUserRoute(
  async ({ session }) => {
    try {
      const userEmail = session.user.email;
      if (!userEmail) {
        return NextResponse.json({ error: "Akses ditolak." }, { status: 401 });
      }

      // Replacing the device needs a code from the old one: disable first.
      if ((await getTwoFactorState(userEmail)).enabled) {
        return NextResponse.json(
          { error: "2FA sudah aktif. Nonaktifkan dulu untuk menggantinya." },
          { status: 409 },
        );
      }

      const secret = generateSecret();
      const recovery = generateRecoveryCodes();
      const appName = "Zee-Index";

      // Long enough to store the recovery codes before entering a code.
      await kv.set(
        `2fa:secret:temp:${userEmail}`,
        { secret, recoveryCodeHashes: recovery.hashes },
        { ex: 900 },
      );

      const otpauth = generateURI({
        issuer: appName,
        label: userEmail,
        secret,
      });
      const qrCodeDataURL = await qrcode.toDataURL(otpauth);

      return NextResponse.json({
        secret,
        qrCodeDataURL,
        recoveryCodes: recovery.codes,
      });
    } catch (error) {
      logger.error({ err: error }, "2FA Generate Error");
      return NextResponse.json(
        { error: "Gagal membuat kode 2FA." },
        { status: 500 },
      );
    }
  },
  { requireEmail: true },
);
