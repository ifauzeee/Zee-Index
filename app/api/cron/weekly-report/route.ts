import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { createCronRoute } from "@/lib/api-middleware";
import { db } from "@/lib/db";
import { sendMail } from "@/lib/mailer";
import { formatBytes } from "@/lib/utils";
import { normalizeAdminEmails } from "@/lib/user-management";
import { getErrorMessage } from "@/lib/errors";
import { withCronLock } from "@/lib/cron-lock";
import { CRON_KEYS } from "@/lib/constants";

export const dynamic = "force-dynamic";

async function doWeeklyReport(): Promise<Response> {
  try {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const adminEmails = normalizeAdminEmails();
    if (adminEmails.length === 0) {
      return NextResponse.json({
        message: "Tidak ada admin untuk dikirimi laporan.",
      });
    }

    const timestamp = { gte: sevenDaysAgo };
    const [downloadCount, uploads] = await Promise.all([
      db.activityLog.count({ where: { type: "DOWNLOAD", timestamp } }),
      // itemSize is stored as text, so the database cannot add it up.
      db.activityLog.findMany({
        where: { type: "UPLOAD", timestamp },
        select: { itemSize: true },
      }),
    ]);
    const uploadCount = uploads.length;
    const totalUploadSize = uploads.reduce(
      (total, { itemSize }) => total + (Number(itemSize) || 0),
      0,
    );

    const reportHtml = `
        <h1>Laporan Aktivitas Mingguan Zee Index</h1>
        <p>Berikut adalah ringkasan aktivitas dalam 7 hari terakhir:</p>
        <ul>
            <li><b>Total File Diunggah:</b> ${uploadCount} file</li>
            <li><b>Total Ukuran Unggahan:</b> ${formatBytes(totalUploadSize)}</li>
            <li><b>Total File Diunduh:</b> ${downloadCount} file</li>
        </ul>
        <p>Laporan ini dibuat secara otomatis pada ${new Date().toLocaleString("id-ID")}.</p>
    `;

    const sent = await sendMail({
      to: adminEmails,
      subject: "Laporan Aktivitas Mingguan Zee Index",
      html: reportHtml,
    });
    if (!sent) {
      return NextResponse.json(
        { error: "Laporan gagal dikirim. Periksa SMTP." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      success: true,
      message: "Laporan mingguan berhasil dikirim.",
    });
  } catch (error: unknown) {
    logger.error(
      { err: getErrorMessage(error) },
      "Gagal membuat laporan mingguan",
    );
    return NextResponse.json(
      { error: "Gagal memproses laporan." },
      { status: 500 },
    );
  }
}

export const GET = createCronRoute(async () => {
  const outcome = await withCronLock(CRON_KEYS.WEEKLY_REPORT, doWeeklyReport);

  if (!outcome.ran) {
    return NextResponse.json({
      success: true,
      skipped: true,
      message: "Laporan mingguan sebelumnya masih dibuat.",
    });
  }

  return outcome.value;
});
