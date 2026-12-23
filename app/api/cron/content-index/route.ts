import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { createCronRoute } from "@/lib/api-middleware";
import { getErrorMessage } from "@/lib/errors";
import { withCronLock } from "@/lib/cron-lock";
import { CRON_KEYS } from "@/lib/constants";

export const dynamic = "force-dynamic";

export const GET = createCronRoute(async () => {
  try {
    const { indexAllPendingContent } = await import("@/lib/search/indexer");
    const { reindexDrive } = await import("@/lib/search-index");
    const outcome = await withCronLock(CRON_KEYS.CONTENT_INDEX, async () => {
      // The file list has to be in the index before its content can be.
      const files = await reindexDrive();
      const content = await indexAllPendingContent();
      return { ...content, failed: content.failed + files.failed };
    });

    if (!outcome.ran) {
      return NextResponse.json({
        success: true,
        skipped: true,
        message: "Previous content indexing run still active.",
      });
    }

    const result = outcome.value;
    logger.info({ ...result }, "Scheduled content indexing completed");

    const hasFailures = result.failed > 0;

    return NextResponse.json(
      {
        success: !hasFailures,
        indexed: result.indexed,
        skipped: result.skipped,
        failed: result.failed,
        message: `Indexed ${result.indexed} file(s) (${result.skipped} skipped, ${result.failed} failed).`,
      },
      { status: hasFailures ? 503 : 200 },
    );
  } catch (error: unknown) {
    const message = getErrorMessage(error, "Unknown error");
    logger.error({ err: message }, "Scheduled content indexing failed");
    return NextResponse.json(
      { error: "Content indexing failed.", details: message },
      { status: 500 },
    );
  }
});
