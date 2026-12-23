import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { invalidateSearchCache } from "@/lib/cache";
import { db } from "@/lib/db";
import { kv } from "@/lib/kv";
import { memoryCache } from "@/lib/memory-cache";
import { logActivity } from "@/lib/activityLogger";
import { durableDb } from "@/lib/durable-data";
import { accessRequestActionSchema } from "@/lib/link-payloads";

export const dynamic = "force-dynamic";

export const GET = createAdminRoute(async () => {
  try {
    const requests = await (
      await durableDb()
    ).accessRequest.findMany({ orderBy: { createdAt: "desc" } });

    return NextResponse.json(
      requests.map(({ createdAt, ...rest }) => ({
        ...rest,
        timestamp: createdAt.getTime(),
      })),
    );
  } catch {
    return NextResponse.json({ error: "Failed to fetch" }, { status: 500 });
  }
});

export const POST = createAdminRoute(
  async ({ body, session }) => {
    try {
      const { action, requestData } = body;

      await durableDb();

      if (action === "approve") {
        const folderId = requestData.folderId.trim();
        const email = requestData.email.toLowerCase().trim();
        await db.folderAccess.upsert({
          where: { folderId_email: { folderId, email } },
          create: { folderId, email },
          update: {},
        });
        await kv.sadd("zee-index:user-access:folders", folderId);
        await kv.sadd(`folder:access:${folderId}`, email);
        memoryCache.delete(`auth:access:${folderId}:${email}`);
        await invalidateSearchCache();

        void logActivity("USER_ACCESS_GRANTED", {
          itemName: requestData.folderName,
          userEmail: session.user?.email,
          targetUser: requestData.email,
          status: "success",
          metadata: {
            source: "access_request_approval",
            folderId: requestData.folderId,
            targetUser: requestData.email,
          },
        });
      }

      await db.accessRequest.deleteMany({
        where: { folderId: requestData.folderId, email: requestData.email },
      });

      return NextResponse.json({ success: true });
    } catch {
      return NextResponse.json({ error: "Action failed" }, { status: 500 });
    }
  },
  { bodySchema: accessRequestActionSchema },
);
