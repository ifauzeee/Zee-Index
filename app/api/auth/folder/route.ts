import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import {
  FOLDER_TOKEN_COOKIE_PREFIX,
  getProtectedFolderCredentials,
} from "@/lib/auth";
import { constantTimeEqual } from "@/lib/security";
import {
  FOLDER_TOKEN_TTL_S,
  isHttpsRequest,
  issueFolderToken,
} from "@/lib/unlock-tokens";
import { checkRateLimit } from "@/lib/ratelimit";
import { ERROR_MESSAGES } from "@/lib/constants";
import bcrypt from "bcryptjs";
import { z } from "zod";

const folderAuthSchema = z.object({
  folderId: z.string().trim().min(1),
  id: z.string().min(1),
  password: z.string().min(1),
});

export const POST = createPublicRoute(
  async ({ request, body }) => {
    const { success } = await checkRateLimit(request, "AUTH");
    if (!success) {
      return NextResponse.json(
        { error: ERROR_MESSAGES.RATE_LIMIT_EXCEEDED },
        { status: 429 },
      );
    }

    try {
      const { folderId, id, password } = body;

      const folderConfig = await getProtectedFolderCredentials(folderId);
      if (!folderConfig) {
        return NextResponse.json(
          {
            error:
              "This folder is not configured for password protection or was not found.",
          },
          { status: 404 },
        );
      }

      const isIdValid = constantTimeEqual(id, folderConfig.id);
      // Check the id before hashing: bcrypt work on a wrong id is a timing
      // oracle for the id, even though the final answer is the same.
      const isPasswordValid =
        isIdValid && (await bcrypt.compare(password, folderConfig.password));
      if (isIdValid && isPasswordValid) {
        const token = await issueFolderToken(folderId, folderConfig.password);
        const response = NextResponse.json({ success: true, token });
        response.cookies.set(
          `${FOLDER_TOKEN_COOKIE_PREFIX}${encodeURIComponent(folderId)}`,
          token,
          {
            httpOnly: true,
            secure: isHttpsRequest(request),
            sameSite: "lax",
            maxAge: FOLDER_TOKEN_TTL_S,
            path: "/",
          },
        );
        return response;
      } else {
        return NextResponse.json(
          { error: "Invalid ID or password." },
          { status: 401 },
        );
      }
    } catch (error) {
      logger.error({ err: error }, "Folder Auth API error");
      return NextResponse.json(
        { error: ERROR_MESSAGES.INTERNAL_SERVER_ERROR },
        { status: 500 },
      );
    }
  },
  { rateLimit: false, bodySchema: folderAuthSchema },
);
