import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { createCronRoute } from "@/lib/api-middleware";
import { getStorageDetails } from "@/lib/drive";
import { sendMail } from "@/lib/mailer";
import { formatBytes } from "@/lib/utils";
import { normalizeAdminEmails } from "@/lib/user-management";
import { kv } from "@/lib/kv";
import { getErrorMessage } from "@/lib/errors";
import { withCronLock } from "@/lib/cron-lock";
import { CRON_KEYS } from "@/lib/constants";

const WARNING_SENT_KEY = "zee-index:storage-warning-sent";

export const dynamic = "force-dynamic";

async function doStorageCheck(): Promise<Response> {
  const threshold = parseFloat(process.env.STORAGE_WARNING_THRESHOLD || "0.90");
  const details = await getStorageDetails();
  const usagePercentage = details.limit > 0 ? details.usage / details.limit : 0;

  if (usagePercentage > threshold) {
    const warningSentTimestamp = await kv.get(WARNING_SENT_KEY);
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

    if (warningSentTimestamp && Number(warningSentTimestamp) > sevenDaysAgo) {
      return NextResponse.json({
        message: "A warning was already sent recently.",
      });
    }

    const adminEmails = normalizeAdminEmails();
    if (adminEmails.length === 0) {
      throw new Error("No admin to send the warning to.");
    }

    const warningHtml = `
        <h1>Zee Index Storage Warning</h1>
        <p>Your Google Drive storage is almost full.</p>
        <ul>
            <li><b>Used:</b> ${formatBytes(details.usage)} (${(usagePercentage * 100).toFixed(2)}%)</li>
            <li><b>Limit:</b> ${formatBytes(details.limit)}</li>
        </ul>
        <p>Remove files you no longer need to avoid problems later.</p>
      `;

    const sent = await sendMail({
      to: adminEmails,
      subject: "Warning: Google Drive storage is almost full",
      html: warningHtml,
    });

    if (!sent) {
      return NextResponse.json(
        { error: "Failed to send the storage warning. Check SMTP." },
        { status: 502 },
      );
    }

    await kv.set(WARNING_SENT_KEY, Date.now());

    return NextResponse.json({
      success: true,
      message: "Storage warning sent.",
    });
  }

  return NextResponse.json({
    success: true,
    message: "Storage usage is below the limit.",
  });
}

export const GET = createCronRoute(async () => {
  try {
    const outcome = await withCronLock(CRON_KEYS.STORAGE_CHECK, doStorageCheck);

    if (!outcome.ran) {
      return NextResponse.json({
        success: true,
        skipped: true,
        message: "Previous storage check still running.",
      });
    }

    return outcome.value;
  } catch (error: unknown) {
    logger.error({ err: getErrorMessage(error) }, "Storage check failed");
    return NextResponse.json(
      { error: "Storage check failed." },
      { status: 500 },
    );
  }
});
