import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import crypto from "crypto";
import { getBaseUrl } from "@/lib/utils";
import { durableDb, listFileRequests } from "@/lib/durable-data";
import {
  fileRequestCreateSchema,
  fileRequestDeleteSchema,
} from "@/lib/link-payloads";

export const POST = createAdminRoute(
  async ({ body, session }) => {
    try {
      const { folderId, folderName, title, expiresIn } = body;
      if (folderId.includes(":") && !folderId.startsWith("local-storage:")) {
        return NextResponse.json(
          { error: "File requests work with Google Drive and local folders." },
          { status: 400 },
        );
      }

      const token = crypto.randomBytes(16).toString("hex");
      const expiresAt = Date.now() + expiresIn * 60 * 60 * 1000;

      await (
        await durableDb()
      ).fileRequest.create({
        data: {
          token,
          folderId,
          folderName,
          title,
          expiresAt: new Date(expiresAt),
          createdBy: session.user.email,
        },
      });

      const publicUrl = `${getBaseUrl()}/request/${token}`;

      return NextResponse.json({ success: true, token, publicUrl });
    } catch (error) {
      logger.error({ err: error }, "Create File Request Error");
      return NextResponse.json(
        { error: "Internal Server Error" },
        { status: 500 },
      );
    }
  },
  { bodySchema: fileRequestCreateSchema },
);

export const dynamic = "force-dynamic";

export const GET = createAdminRoute(async () => {
  try {
    await (
      await durableDb()
    ).fileRequest.deleteMany({ where: { expiresAt: { lte: new Date() } } });

    return NextResponse.json(await listFileRequests());
  } catch (error) {
    logger.error({ err: error }, "Get File Requests Error");
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
});

export const DELETE = createAdminRoute(
  async ({ body }) => {
    try {
      await (
        await durableDb()
      ).fileRequest.deleteMany({ where: { token: body.token } });
      return NextResponse.json({ success: true });
    } catch (error) {
      logger.error({ err: error }, "Delete File Request Error");
      return NextResponse.json(
        { error: "Internal Server Error" },
        { status: 500 },
      );
    }
  },
  { bodySchema: fileRequestDeleteSchema },
);
