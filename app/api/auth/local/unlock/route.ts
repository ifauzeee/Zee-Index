import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { getLocalStorageAuthSecret } from "@/lib/local-auth-secret";
import { isHashedLocalStoragePassword } from "@/lib/app-config";
import { constantTimeEqual } from "@/lib/security";
import {
  LOCAL_TOKEN_TTL_S,
  getLocalStorageLock,
  isHttpsRequest,
  issueLocalUnlockToken,
} from "@/lib/unlock-tokens";
import { createPublicRoute, ApiRouteError } from "@/lib/api-middleware";

const unlockBodySchema = z.object({
  password: z.string().min(1, "Password is required"),
});

export const POST = createPublicRoute(
  async ({ body, request }) => {
    const secret = getLocalStorageAuthSecret();
    if (!secret) {
      logger.error(
        "[LocalAuth] NEXTAUTH_SECRET is invalid for local storage auth",
      );
      throw new ApiRouteError(
        503,
        "Server authentication secret is not configured.",
      );
    }

    const lock = await getLocalStorageLock();
    if (!lock.password) {
      return NextResponse.json({ success: true, message: "Not protected" });
    }

    const isHashed = isHashedLocalStoragePassword(lock.password);
    if (!isHashed) {
      // Legacy plaintext config still accepted for unlock, but never preferred.
      logger.warn(
        "[LocalAuth] Using legacy plaintext local storage password; migrate to bcrypt hash",
      );
    }
    const isPasswordCorrect = isHashed
      ? await bcrypt.compare(body.password, lock.password)
      : constantTimeEqual(body.password, lock.password);

    if (isPasswordCorrect) {
      const token = await issueLocalUnlockToken(secret, lock.password);
      const response = NextResponse.json({ success: true });
      response.cookies.set("local_storage_token", token, {
        httpOnly: true,
        secure: isHttpsRequest(request),
        sameSite: "lax",
        maxAge: LOCAL_TOKEN_TTL_S,
        path: "/",
      });

      return response;
    }

    throw new ApiRouteError(401, "Invalid password");
  },
  {
    bodySchema: unlockBodySchema,
    rateLimit: "AUTH",
    includeSession: false,
  },
);

export const dynamic = "force-dynamic";
