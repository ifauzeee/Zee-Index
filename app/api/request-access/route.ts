import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createUserRoute } from "@/lib/api-middleware";
import { sendMail } from "@/lib/mailer";
import { kv } from "@/lib/kv";
import { logActivity } from "@/lib/activityLogger";
import { durableDb } from "@/lib/durable-data";
import { listAdminEmails } from "@/lib/user-management";
import { escapeHtml } from "@/lib/html-utils";
import { accessRequestCreateSchema } from "@/lib/link-payloads";

const ACCESS_REQUEST_DEDUPE_SECONDS = 3600;

export const POST = createUserRoute(
  async ({ body, session }) => {
    try {
      if (!session.user || session.user.isGuest) {
        return NextResponse.json(
          { error: "Fitur ini hanya untuk pengguna terdaftar." },
          { status: 403 },
        );
      }

      if (!session.user.email) {
        return NextResponse.json(
          { error: "Email pengguna tidak tersedia." },
          { status: 400 },
        );
      }

      const { folderId, folderName } = body;

      // Every request e-mails all admins; send at most one per user and
      // folder per hour so a script cannot flood their inbox (Z2-18).
      const dedupeKey = `access-request:sent:${session.user.email.toLowerCase()}:${folderId}`;
      const sentCount = await kv.incr(dedupeKey);
      if (sentCount === 1) {
        await kv.expire(dedupeKey, ACCESS_REQUEST_DEDUPE_SECONDS);
      } else {
        return NextResponse.json({
          success: true,
          message: "Permintaan akses sudah dikirim.",
        });
      }

      const { email, name } = session.user;
      const details = { folderName, name, createdAt: new Date() };
      await (
        await durableDb()
      ).accessRequest.upsert({
        where: { folderId_email: { folderId, email } },
        create: { folderId, email, ...details },
        update: details,
      });

      const adminEmails = await listAdminEmails();
      if (adminEmails.length > 0) {
        const safeEmail = escapeHtml(session.user.email);
        const safeFolderName = escapeHtml(folderName);
        const emailHtml = `
        <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eaeaea; border-radius: 10px;">
          <h2>Permintaan Akses Baru</h2>
          <ul style="list-style: none; padding: 0;">
            <li><strong>User:</strong> ${safeEmail}</li>
            <li><strong>Folder:</strong> ${safeFolderName}</li>
          </ul>
          <p>Buka Dashboard Admin untuk menyetujui.</p>
        </div>
      `;

        await sendMail({
          to: adminEmails,
          subject: `[Request Access] ${safeFolderName}`,
          html: emailHtml,
        });
      }

      void logActivity("ACCESS_REQUESTED", {
        itemName: folderName,
        itemId: folderId,
        userEmail: session.user.email,
        status: "success",
      });

      return NextResponse.json({
        success: true,
        message: "Permintaan akses dikirim ke Admin.",
      });
    } catch (error: unknown) {
      logger.error({ err: error }, "Request Access Error");
      return NextResponse.json(
        { error: "Gagal memproses permintaan." },
        { status: 500 },
      );
    }
  },
  { bodySchema: accessRequestCreateSchema, rateLimit: "AUTH" },
);
