import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminRoute } from "@/lib/api-middleware";
import { kv } from "@/lib/kv";
import { EVENT_PIPELINE_KEYS } from "@/lib/events/pipeline";

import type { ActivityLog } from "@/lib/activityLogger";

const LOGS_PER_PAGE = 50;

export const dynamic = "force-dynamic";

const logsQuerySchema = z.object({
  offset: z.coerce.number().int().min(0).default(0),
});

export const GET = createAdminRoute(
  async ({ query }) => {
    const { offset } = query;

    try {
      const rawLogs = await kv.zrange<unknown>(
        EVENT_PIPELINE_KEYS.activityLog,
        offset,
        offset + LOGS_PER_PAGE - 1,
        { rev: true },
      );

      const logs: ActivityLog[] = rawLogs
        .map((entry) => {
          try {
            return typeof entry === "string" ? JSON.parse(entry) : entry;
          } catch (e) {
            logger.error({ err: e, entry }, "Failed to parse a log entry");
            return null;
          }
        })
        .filter((log): log is ActivityLog => log !== null);

      return NextResponse.json({
        logs,
        // Count the rows read, not the ones that could be parsed.
        hasMore: rawLogs.length === LOGS_PER_PAGE,
      });
    } catch (error) {
      logger.error({ err: error }, "Failed to fetch activity logs");
      return NextResponse.json(
        { error: "Failed to fetch activity logs." },
        { status: 500 },
      );
    }
  },
  { querySchema: logsQuerySchema },
);
