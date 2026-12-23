import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { invalidateSearchCache } from "@/lib/cache";
import { db } from "@/lib/db";
import { kv } from "@/lib/kv";
import { memoryCache } from "@/lib/memory-cache";
import { logActivity } from "@/lib/activityLogger";
import { REDIS_KEYS } from "@/lib/constants";
import {
  accessRequestActionSchema,
  parseAccessRequestRecord,
  serializeAccessRequestRecord,
  type AccessRequestRecord,
} from "@/lib/link-payloads";

export const dynamic = "force-dynamic";

export const GET = createAdminRoute(async () => {
  try {
    const requests = await kv.smembers(REDIS_KEYS.ACCESS_REQUESTS);

    const parsedRequests = requests
      .map((requestEntry) => parseAccessRequestRecord(requestEntry))
      .filter(
        (requestEntry): requestEntry is AccessRequestRecord =>
          requestEntry !== null,
      );

    parsedRequests.sort((a, b) => b.timestamp - a.timestamp);

    return NextResponse.json(parsedRequests);
  } catch {
    return NextResponse.json({ error: "Failed to fetch" }, { status: 500 });
  }
});

export const POST = createAdminRoute(
  async ({ body, session }) => {
    try {
      const { action, requestData } = body;

      const allRequests = await kv.smembers(REDIS_KEYS.ACCESS_REQUESTS);

      let targetToRemove: string | null = null;

      for (const requestEntry of allRequests) {
        const parsed = parseAccessRequestRecord(requestEntry);
        if (!parsed) {
          continue;
        }

        if (
          parsed.folderId === requestData.folderId &&
          parsed.email === requestData.email &&
          parsed.timestamp === requestData.timestamp
        ) {
          targetToRemove = requestEntry;
          break;
        }
      }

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

        void logActivity("ADMIN_ADDED", {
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

      try {
        if (targetToRemove) {
          await kv.srem(REDIS_KEYS.ACCESS_REQUESTS, targetToRemove);
        } else {
          await kv.srem(
            REDIS_KEYS.ACCESS_REQUESTS,
            serializeAccessRequestRecord(requestData),
          );
        }
      } catch {
        // cleanup failure — non-critical
      }

      try {
        await kv.srem(REDIS_KEYS.ACCESS_REQUESTS, "[object Object]");
      } catch {
        // cleanup failure — non-critical
      }

      return NextResponse.json({ success: true });
    } catch {
      return NextResponse.json({ error: "Action failed" }, { status: 500 });
    }
  },
  { bodySchema: accessRequestActionSchema },
);
