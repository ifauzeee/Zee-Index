import { logger } from "@/lib/logger";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { SignJWT } from "jose";
import crypto from "crypto";
import { db } from "@/lib/db";
import type { ShareLink } from "@/lib/store";
import { sendMail } from "@/lib/mailer";
import { buildDownloadUrl, getBaseUrl } from "@/lib/utils";
import {
  parseShareDuration,
  shareCreateRequestSchema,
  type ShareCreateRequest,
} from "@/lib/link-payloads";
import { idFromSharePath } from "@/lib/share-grant";
import { logActivity } from "@/lib/activityLogger";
import { escapeHtml } from "@/lib/html-utils";
import { getTranslations } from "next-intl/server";

type ShareTranslationKey =
  | "securityPolicySensitive"
  | "invalidExpire"
  | "createFail"
  | "emailSubject"
  | "collection"
  | "share"
  | "emailHello"
  | "emailBody"
  | "item"
  | "path"
  | "expiresAt"
  | "loginRequired"
  | "yes"
  | "no"
  | "manageText";

type ShareTranslator = (
  key: ShareTranslationKey,
  values?: Record<string, unknown>,
) => string;

const SHARE_MESSAGES_ID: Record<ShareTranslationKey, string> = {
  securityPolicySensitive:
    "Kebijakan Keamanan: Dokumen sensitif wajib login untuk dibagikan.",
  invalidExpire:
    "Format expiresIn tidak valid. Gunakan format seperti 1h, 7d, 30d, paling lama 365d.",
  createFail: "Gagal membuat tautan berbagi.",
  emailSubject: "Notifikasi {type} baru dibuat",
  collection: "Koleksi",
  share: "Berbagi",
  emailHello: "Halo Admin",
  emailBody: "{type} baru telah dibuat oleh {email}.",
  item: "Item:",
  path: "Path:",
  expiresAt: "Kedaluwarsa:",
  loginRequired: "Wajib Login:",
  yes: "Ya",
  no: "Tidak",
  manageText:
    "Silakan masuk ke dashboard admin untuk mengelola tautan berbagi ini.",
};

const SHARE_MESSAGES_EN: Record<ShareTranslationKey, string> = {
  securityPolicySensitive:
    "Security Policy: Sensitive documents require login before sharing.",
  invalidExpire:
    "Invalid expiresIn format. Use a format like 1h, 7d or 30d, up to 365d.",
  createFail: "Failed to create share link.",
  emailSubject: "New {type} has been created",
  collection: "Collection",
  share: "Share",
  emailHello: "Hello Admin",
  emailBody: "A new {type} has been created by {email}.",
  item: "Item:",
  path: "Path:",
  expiresAt: "Expires At:",
  loginRequired: "Login Required:",
  yes: "Yes",
  no: "No",
  manageText: "Please open the admin dashboard to manage this share link.",
};

function interpolate(
  template: string,
  values?: Record<string, unknown>,
): string {
  if (!values) {
    return template;
  }

  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key];
    return value === undefined || value === null ? "" : String(value);
  });
}

async function getShareTranslator(locale: string): Promise<ShareTranslator> {
  const fallbackMessages =
    locale === "id" ? SHARE_MESSAGES_ID : SHARE_MESSAGES_EN;

  try {
    const translator = await getTranslations({
      locale,
      namespace: "Api.Share",
    });
    return (key, values) =>
      translator(key as Parameters<typeof translator>[0], values as never);
  } catch {
    return (key, values) => interpolate(fallbackMessages[key], values);
  }
}

export const POST = createAdminRoute(
  async ({ body, session, request }) => {
    const locale = request.cookies.get("NEXT_LOCALE")?.value || "id";
    const t = await getShareTranslator(locale);

    try {
      const {
        path,
        itemName,
        expiresIn,
        loginRequired,
        items,
        maxUses,
        preventDownload,
        directDownload,
        hasWatermark,
        watermarkText,
      }: ShareCreateRequest = body;
      const isCollection = items && items.length > 0;

      const sensitiveKeywords = [
        "ktp",
        "password",
        "rahasia",
        "secret",
        "keuangan",
        "finance",
        "invoice",
        "identitas",
        "credential",
        ".env",
        "id_card",
        "confidential",
        "slip_gaji",
      ];

      const checkName = (name: string) =>
        sensitiveKeywords.some((keyword) =>
          name.toLowerCase().includes(keyword),
        );

      const isSensitive =
        checkName(itemName) ||
        (isCollection &&
          items.some((item) => item.name && checkName(item.name)));

      if (isSensitive && !loginRequired) {
        return NextResponse.json(
          {
            error: t("securityPolicySensitive"),
          },
          { status: 403 },
        );
      }

      const durationSeconds = parseShareDuration(expiresIn);
      if (!durationSeconds) {
        return NextResponse.json(
          {
            error: t("invalidExpire"),
          },
          { status: 400 },
        );
      }

      const secret = new TextEncoder().encode(process.env.SHARE_SECRET_KEY!);
      const jti = crypto.randomUUID();
      const expiresAtDate = new Date(Date.now() + durationSeconds * 1000);

      const sharePath = isCollection ? `/share/${jti}` : path!;
      const shareName = itemName;

      const token = await new SignJWT({
        shareId: jti,
        loginRequired: loginRequired ?? false,
        preventDownload: preventDownload ?? false,
        directDownload: directDownload ?? false,
        hasWatermark: hasWatermark ?? false,
        watermarkText: watermarkText || null,
      })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime(expiresAtDate)
        .setJti(jti)
        .sign(secret);

      let shareableUrl: string;
      if (directDownload && !isCollection && path) {
        const fileId = path.includes("/file/") ? idFromSharePath(path) : null;
        if (fileId) {
          shareableUrl = `${getBaseUrl()}${buildDownloadUrl(fileId, { shareToken: token })}`;
        } else {
          shareableUrl = `${getBaseUrl()}${sharePath}?share_token=${token}`;
        }
      } else {
        shareableUrl = `${getBaseUrl()}${sharePath}?share_token=${token}`;
      }

      const shareLinkRecord = await db.shareLink.create({
        data: {
          id: jti,
          path: sharePath,
          token,
          jti,
          expiresAt: expiresAtDate,
          loginRequired: loginRequired ?? false,
          itemName: shareName,
          isCollection: isCollection,
          items: isCollection ? items : undefined,
          maxUses: maxUses ?? null,
          preventDownload: preventDownload ?? false,
          directDownload: directDownload ?? false,
          hasWatermark: hasWatermark ?? false,
          watermarkText: watermarkText || null,
          createdBy: session.user?.email?.toLowerCase().trim() || null,
        },
      });

      void logActivity("SHARE_LINK_CREATED", {
        itemName: shareName,
        userEmail: session.user?.email,
        userRole: "ADMIN",
        status: "success",
        metadata: { shareId: jti, sharePath },
      });

      const newShareLink: ShareLink = {
        id: shareLinkRecord.id,
        path: shareLinkRecord.path,
        token: shareLinkRecord.token,
        jti: shareLinkRecord.jti,
        expiresAt: shareLinkRecord.expiresAt.toISOString(),
        loginRequired: shareLinkRecord.loginRequired,
        itemName: shareLinkRecord.itemName,
        isCollection: shareLinkRecord.isCollection,
        maxUses: shareLinkRecord.maxUses,
        preventDownload: shareLinkRecord.preventDownload,
        directDownload: shareLinkRecord.directDownload,
        hasWatermark: shareLinkRecord.hasWatermark,
        watermarkText: shareLinkRecord.watermarkText,
      };

      const adminEmails =
        process.env.ADMIN_EMAILS?.split(",")
          .map((email: string) => email.trim())
          .filter(Boolean) || [];
      if (adminEmails.length > 0) {
        await sendMail({
          to: adminEmails,
          subject: t("emailSubject", {
            type: isCollection ? t("collection") : t("share"),
          }),
          html: `
    
        <p>${t("emailHello")},</p>
                <p>${t("emailBody", { type: (isCollection ? t("collection") : t("share")).toLowerCase(), email: escapeHtml(session?.user?.email || "Unknown") })}</p>
                <ul>
                    <li><b>${t("item")}</b> ${escapeHtml(shareName)}</li>
                    <li><b>${t("path")}</b> ${escapeHtml(sharePath)}</li>
                    <li><b>${t("expiresAt")}</b> ${expiresAtDate.toLocaleString(locale === "id" ? "id-ID" : "en-US", { timeZone: "Asia/Jakarta" })}</li>
                    <li><b>${t("loginRequired")}</b> ${loginRequired ? t("yes") : t("no")}</li>
                </ul>
    
            <p>${t("manageText")}</p>
            `,
        });
      }

      return NextResponse.json({ shareableUrl, token, jti, newShareLink });
    } catch (error) {
      logger.error({ err: error }, "Error generating share link");
      return NextResponse.json({ error: t("createFail") }, { status: 500 });
    }
  },
  { requireEmail: true, bodySchema: shareCreateRequestSchema },
);
