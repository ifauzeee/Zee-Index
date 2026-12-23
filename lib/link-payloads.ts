import { z } from "zod";
import { parseSchemaValue } from "@/lib/telemetry";
import { isWatermarkTextSupported } from "@/lib/watermark-text";
import { FILE_REQUEST_MAX_BYTES } from "@/lib/constants";

export const shareTokenPayloadSchema = z
  .object({
    exp: z.number().optional(),
    iat: z.number().optional(),
    jti: z.string().min(1).optional(),
    folderId: z.string().min(1).optional(),
    loginRequired: z.boolean().optional(),
    preventDownload: z.boolean().optional(),
    directDownload: z.boolean().optional(),
    hasWatermark: z.boolean().optional(),
    watermarkText: z.string().nullable().optional(),
  })
  .passthrough();

export const watermarkTextSchema = z
  .string()
  .max(100)
  .refine(isWatermarkTextSupported, "Use Latin letters only.");

// Items of a shared collection, as listed by the file browser. Local-storage
// and provider files have no webViewLink, trashed flag or (on some
// providers) createdTime, so those stay optional.
const sharedItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  mimeType: z.string(),
  size: z.string().optional(),
  modifiedTime: z.string(),
  createdTime: z.string().optional(),
  source: z
    .enum(["google-drive", "local", "s3", "webdav", "dropbox"])
    .optional(),
  path: z.string().optional(),
  webViewLink: z.string().optional(),
  webContentLink: z.string().optional(),
  thumbnailLink: z.string().optional(),
  hasThumbnail: z.boolean(),
  isFolder: z.boolean(),
  isProtected: z.boolean().optional(),
  parents: z.array(z.string()).optional(),
  owners: z
    .array(
      z.object({
        displayName: z.string(),
      }),
    )
    .optional(),
  lastModifyingUser: z
    .object({
      displayName: z.string(),
    })
    .optional(),
  md5Checksum: z.string().optional(),
  imageMediaMetadata: z
    .object({
      width: z.number(),
      height: z.number(),
    })
    .optional(),
  videoMediaMetadata: z
    .object({
      width: z.number(),
      height: z.number(),
      durationMillis: z.string(),
    })
    .optional(),
  trashed: z.boolean().optional(),
  sharedWithMeTime: z.string().optional(),
  shortcutDetails: z
    .object({
      targetId: z.string(),
      targetMimeType: z.string(),
    })
    .optional(),
});

const shareCollectionItemsSchema = z.array(sharedItemSchema);

export const shareMaxUsesSchema = z.number().int().min(1).max(100_000);

export const MAX_SHARE_SECONDS = 365 * 24 * 60 * 60;
const SECONDS_PER_UNIT = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };

/** Seconds in `1h`, `7d`, ..., or null when malformed, zero or over a year. */
export function parseShareDuration(value: string): number | null {
  const match = value.match(/^(\d+)([smhdw])$/);
  if (!match) return null;
  const unit = match[2] as keyof typeof SECONDS_PER_UNIT;
  const seconds = Number(match[1]) * SECONDS_PER_UNIT[unit];
  return seconds > 0 && seconds <= MAX_SHARE_SECONDS ? seconds : null;
}

export const shareCreateRequestSchema = z
  .object({
    path: z.string().min(1).optional(),
    itemName: z.string().min(1),
    type: z.enum(["timed", "session"]),
    expiresIn: z.string().min(1),
    loginRequired: z.boolean().optional(),
    items: shareCollectionItemsSchema.optional(),
    maxUses: shareMaxUsesSchema.nullable().optional(),
    preventDownload: z.boolean().optional(),
    directDownload: z.boolean().optional(),
    hasWatermark: z.boolean().optional(),
    watermarkText: watermarkTextSchema.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    const hasCollection = Array.isArray(value.items) && value.items.length > 0;
    if (!hasCollection && !value.path) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Either path or collection items are required.",
        path: ["path"],
      });
    }
  });

export const shareTokenRequestSchema = z.object({
  shareToken: z.string().min(1),
});

export const shareDeleteRequestSchema = z.object({
  id: z.string().min(1),
  jti: z.string().min(1),
});

export const shareRevokeRequestSchema = z.object({
  jti: z.string().min(1),
});

export const fileRequestCreateSchema = z.object({
  folderId: z.string().min(1),
  folderName: z.string().min(1),
  title: z.string().min(1),
  expiresIn: z
    .number()
    .int()
    .min(1)
    .max(MAX_SHARE_SECONDS / 3600),
});

const fileRequestLinkSchema = z.object({
  token: z.string().min(1),
  folderId: z.string().min(1),
  folderName: z.string().min(1),
  title: z.string().min(1),
  expiresAt: z.number(),
  createdAt: z.number(),
  createdBy: z.string().optional(),
  type: z.literal("file-request"),
});

export const fileRequestDeleteSchema = z.object({
  token: z.string().min(1),
});

export const fileRequestUploadInitSchema = z.object({
  name: z.string().min(1),
  mimeType: z.string().min(1),
  size: z.number().nonnegative().max(FILE_REQUEST_MAX_BYTES),
  subfolder: z.string().optional(),
});

const accessRequestRecordSchema = z
  .object({
    folderId: z.string().min(1),
    folderName: z.string().optional(),
    email: z.string().min(1),
    name: z.string().nullable().optional(),
    timestamp: z.number(),
  })
  .passthrough();

export const accessRequestCreateSchema = z.object({
  folderId: z.string().min(1),
  folderName: z.string().min(1),
});

export const accessRequestActionSchema = z.object({
  action: z.enum(["approve", "reject"]),
  requestData: accessRequestRecordSchema,
});

export type ShareTokenPayload = z.infer<typeof shareTokenPayloadSchema>;
export type ShareCreateRequest = z.infer<typeof shareCreateRequestSchema>;
export type FileRequestLink = z.infer<typeof fileRequestLinkSchema>;
export type AccessRequestRecord = z.infer<typeof accessRequestRecordSchema>;

export function parseFileRequestLink(value: unknown): FileRequestLink | null {
  return parseSchemaValue(value, fileRequestLinkSchema);
}

export function serializeFileRequestLink(
  value: FileRequestLink,
): FileRequestLink {
  return fileRequestLinkSchema.parse(value);
}

export function parseAccessRequestRecord(
  value: unknown,
): AccessRequestRecord | null {
  return parseSchemaValue(value, accessRequestRecordSchema);
}

export function serializeAccessRequestRecord(
  value: AccessRequestRecord,
): string {
  return JSON.stringify(accessRequestRecordSchema.parse(value));
}

export function parseShareCollectionItems(value: unknown) {
  return parseSchemaValue(value, shareCollectionItemsSchema);
}
