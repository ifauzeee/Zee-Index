import { z } from "zod";
import { logger } from "@/lib/logger";

// Values .env.example used to ship. They are public, so anyone could sign in
// with them.
const EXAMPLE_VALUES = [
  "your-secure-password",
  "generate-random-string-for-cron-protection",
];
const isNotExample = (value: string) => !EXAMPLE_VALUES.includes(value);

const envSchema = z.object({
  GOOGLE_CLIENT_ID: z.string().optional().or(z.literal("")),
  GOOGLE_CLIENT_SECRET: z.string().optional().or(z.literal("")),
  NEXT_PUBLIC_ROOT_FOLDER_ID: z.string().optional().or(z.literal("")),

  NEXTAUTH_SECRET: z
    .string()
    .min(32, "NEXTAUTH_SECRET must be at least 32 characters"),
  NEXTAUTH_URL: z.string().url("NEXTAUTH_URL must be a valid URL"),
  SHARE_SECRET_KEY: z
    .string()
    .min(32, "SHARE_SECRET_KEY must be at least 32 characters"),

  ADMIN_EMAILS: z.string().min(1, "ADMIN_EMAILS is required"),
  ADMIN_PASSWORD: z
    .string()
    .refine(isNotExample, "ADMIN_PASSWORD still has the example value")
    .optional()
    .or(z.literal("")),
  ADMIN_PASSWORD_HASH: z.string().optional().or(z.literal("")),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().optional().or(z.literal("")),

  GOOGLE_REFRESH_TOKEN: z.string().optional().or(z.literal("")),
  PRIVATE_FOLDER_IDS: z.string().optional(),
  STORAGE_LIMIT_GB: z.string().optional(),
  STORAGE_WARNING_THRESHOLD: z.string().optional(),
  CRON_SECRET: z
    .string()
    .min(16, "CRON_SECRET must be at least 16 characters")
    .refine(isNotExample, "CRON_SECRET still has the example value")
    .optional()
    .or(z.literal("")),
  SETUP_TOKEN: z
    .string()
    .min(16, "SETUP_TOKEN must be at least 16 characters")
    .optional()
    .or(z.literal("")),

  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().optional(),

  NOTIFY_DISCORD_WEBHOOK: z.string().optional().or(z.literal("")),
  NOTIFY_TELEGRAM_BOT_TOKEN: z.string().optional().or(z.literal("")),
  NOTIFY_TELEGRAM_CHAT_ID: z.string().optional().or(z.literal("")),

  STORAGE_PROVIDER: z.string().optional().default("google-drive"),
  DEFAULT_STORAGE: z.string().optional(),
  STORAGE_S3_ENDPOINT: z.string().optional().or(z.literal("")),
  STORAGE_S3_REGION: z.string().optional().or(z.literal("")),
  STORAGE_S3_BUCKET: z.string().optional().or(z.literal("")),
  STORAGE_S3_ACCESS_KEY_ID: z.string().optional().or(z.literal("")),
  STORAGE_S3_SECRET_ACCESS_KEY: z.string().optional().or(z.literal("")),
  STORAGE_S3_FORCE_PATH_STYLE: z.string().optional().or(z.literal("")),
  STORAGE_S3_ROOT_NAME: z.string().optional().or(z.literal("")),
  STORAGE_WEBDAV_URL: z.string().optional().or(z.literal("")),
  STORAGE_WEBDAV_USERNAME: z.string().optional().or(z.literal("")),
  STORAGE_WEBDAV_PASSWORD: z.string().optional().or(z.literal("")),
  STORAGE_WEBDAV_BASEPATH: z.string().optional().or(z.literal("")),
  STORAGE_WEBDAV_ROOT_NAME: z.string().optional().or(z.literal("")),
  STORAGE_DROPBOX_ACCESS_TOKEN: z.string().optional().or(z.literal("")),
  STORAGE_DROPBOX_REFRESH_TOKEN: z.string().optional().or(z.literal("")),
  STORAGE_DROPBOX_APP_KEY: z.string().optional().or(z.literal("")),
  STORAGE_DROPBOX_APP_SECRET: z.string().optional().or(z.literal("")),
  STORAGE_DROPBOX_BASEPATH: z.string().optional().or(z.literal("")),
  STORAGE_DROPBOX_ROOT_NAME: z.string().optional().or(z.literal("")),
  TMDB_API_KEY: z.string().optional(),
  ALLOW_SEARCH_INDEXING: z.string().optional(),
  SHARE_SENSITIVE_KEYWORDS: z.string().optional(),
  ANALYZE: z.string().optional(),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .optional()
    .or(z.literal("")),
  ALLOWED_ORIGINS: z.string().optional(),
  DOWNLOAD_TIMEOUT_MS: z
    .string()
    .regex(/^\d*$/, "DOWNLOAD_TIMEOUT_MS must be a number of milliseconds")
    .optional(),
  LOCAL_STORAGE_PATH: z.string().optional(),
  NEXT_PUBLIC_APP_NAME: z.string().optional(),
  NEXT_PUBLIC_ENABLE_LOCAL_STORAGE: z.string().optional(),
  NEXT_PUBLIC_LOCAL_STORAGE_NAME: z.string().optional(),
  NEXT_PUBLIC_MANUAL_DRIVES: z.string().optional(),
});

type Env = z.infer<typeof envSchema>;

export function validateOnStartup(): Env {
  if (
    process.env.NODE_ENV === "test" ||
    process.env.SKIP_ENV_VALIDATION === "1" ||
    process.env.SKIP_ENV_VALIDATION === "true" ||
    process.env.NEXT_PHASE === "phase-production-build"
  ) {
    // Provide fallback defaults to satisfy zod schemas during build time
    return {
      GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || "",
      GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || "",
      NEXT_PUBLIC_ROOT_FOLDER_ID: process.env.NEXT_PUBLIC_ROOT_FOLDER_ID || "",
      NEXTAUTH_SECRET:
        process.env.NEXTAUTH_SECRET || "12345678901234567890123456789012",
      NEXTAUTH_URL: process.env.NEXTAUTH_URL || "http://localhost:3000",
      SHARE_SECRET_KEY:
        process.env.SHARE_SECRET_KEY || "12345678901234567890123456789012",
      ADMIN_EMAILS: process.env.ADMIN_EMAILS || "admin@example.com",
      ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || "password",
      ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH || "",

      DATABASE_URL: process.env.DATABASE_URL || "postgresql://",
      REDIS_URL: process.env.REDIS_URL || "",
      GOOGLE_REFRESH_TOKEN: process.env.GOOGLE_REFRESH_TOKEN || "",
      SMTP_HOST: process.env.SMTP_HOST || "",
      SMTP_PORT: process.env.SMTP_PORT || "",
      SMTP_USER: process.env.SMTP_USER || "",
      SMTP_PASS: process.env.SMTP_PASS || "",
      EMAIL_FROM: process.env.EMAIL_FROM || "",
      NOTIFY_DISCORD_WEBHOOK: process.env.NOTIFY_DISCORD_WEBHOOK || "",
      NOTIFY_TELEGRAM_BOT_TOKEN: process.env.NOTIFY_TELEGRAM_BOT_TOKEN || "",
      NOTIFY_TELEGRAM_CHAT_ID: process.env.NOTIFY_TELEGRAM_CHAT_ID || "",
      STORAGE_PROVIDER: process.env.STORAGE_PROVIDER || "google-drive",
      DEFAULT_STORAGE: process.env.DEFAULT_STORAGE || "",
      STORAGE_S3_ENDPOINT: process.env.STORAGE_S3_ENDPOINT || "",
      STORAGE_S3_REGION: process.env.STORAGE_S3_REGION || "",
      STORAGE_S3_BUCKET: process.env.STORAGE_S3_BUCKET || "",
      STORAGE_S3_ACCESS_KEY_ID: process.env.STORAGE_S3_ACCESS_KEY_ID || "",
      STORAGE_S3_SECRET_ACCESS_KEY:
        process.env.STORAGE_S3_SECRET_ACCESS_KEY || "",
      STORAGE_S3_FORCE_PATH_STYLE:
        process.env.STORAGE_S3_FORCE_PATH_STYLE || "",
      STORAGE_S3_ROOT_NAME: process.env.STORAGE_S3_ROOT_NAME || "",
      STORAGE_WEBDAV_URL: process.env.STORAGE_WEBDAV_URL || "",
      STORAGE_WEBDAV_USERNAME: process.env.STORAGE_WEBDAV_USERNAME || "",
      STORAGE_WEBDAV_PASSWORD: process.env.STORAGE_WEBDAV_PASSWORD || "",
      STORAGE_WEBDAV_BASEPATH: process.env.STORAGE_WEBDAV_BASEPATH || "",
      STORAGE_WEBDAV_ROOT_NAME: process.env.STORAGE_WEBDAV_ROOT_NAME || "",
      STORAGE_DROPBOX_ACCESS_TOKEN:
        process.env.STORAGE_DROPBOX_ACCESS_TOKEN || "",
      STORAGE_DROPBOX_REFRESH_TOKEN:
        process.env.STORAGE_DROPBOX_REFRESH_TOKEN || "",
      STORAGE_DROPBOX_APP_KEY: process.env.STORAGE_DROPBOX_APP_KEY || "",
      STORAGE_DROPBOX_APP_SECRET: process.env.STORAGE_DROPBOX_APP_SECRET || "",
      STORAGE_DROPBOX_BASEPATH: process.env.STORAGE_DROPBOX_BASEPATH || "",
      STORAGE_DROPBOX_ROOT_NAME: process.env.STORAGE_DROPBOX_ROOT_NAME || "",
      TMDB_API_KEY: process.env.TMDB_API_KEY || "",
      ALLOW_SEARCH_INDEXING: process.env.ALLOW_SEARCH_INDEXING || "",
      SHARE_SENSITIVE_KEYWORDS: process.env.SHARE_SENSITIVE_KEYWORDS || "",
      ANALYZE: process.env.ANALYZE || "",
    } as Env;
  }

  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    logger.error(
      {
        issues: result.error.issues.map((issue) => ({
          variable: issue.path.join("."),
          message: issue.message,
        })),
      },
      "[Env] Startup failed: invalid environment variables. Check your .env file.",
    );

    if (process.env.NODE_ENV === "production") {
      process.exit(1);
    }
    return process.env as unknown as Env;
  }

  const adminPassword = (result.data.ADMIN_PASSWORD || "").trim();
  const adminPasswordHash = (result.data.ADMIN_PASSWORD_HASH || "").trim();

  if (!adminPassword && !adminPasswordHash) {
    logger.error(
      "[Env] ADMIN_PASSWORD or ADMIN_PASSWORD_HASH is required for admin login.",
    );
    if (process.env.NODE_ENV === "production") {
      process.exit(1);
    }
  } else if (adminPassword && adminPassword.length < 8 && !adminPasswordHash) {
    logger.error(
      "[Env] ADMIN_PASSWORD must be at least 8 characters (or set ADMIN_PASSWORD_HASH).",
    );
    if (process.env.NODE_ENV === "production") {
      process.exit(1);
    }
  } else if (
    process.env.NODE_ENV === "production" &&
    adminPassword &&
    !adminPasswordHash
  ) {
    logger.warn(
      "[Env] ADMIN_PASSWORD is plaintext. Prefer ADMIN_PASSWORD_HASH (bcrypt) in production.",
    );
  }

  // Detect bcrypt hashes corrupted by Docker Compose interpolation: Compose
  // expands "$" inside .env values (env_file), so e.g. "$zh" in "$2b$10$zh.…"
  // is read as the empty variable "${zh}", producing a hash that never matches.
  const bcryptHashPattern = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
  if (adminPasswordHash && !bcryptHashPattern.test(adminPasswordHash)) {
    logger.warn(
      "[Env] ADMIN_PASSWORD_HASH does not look like a valid bcrypt hash — it may have been " +
        'corrupted by Docker Compose interpolation (values containing "$" are expanded, ' +
        'e.g. "$zh" → ""). When deploying with `docker compose`, use a plaintext ' +
        'ADMIN_PASSWORD (min 8 chars) instead, or escape every "$" as "$$" if all ' +
        "consumers are Compose. See docs/FAQ.md.",
    );
  }

  const warnings: string[] = [];
  if (!process.env.REDIS_URL)
    warnings.push(
      "REDIS_URL is not set. Temporary data will not persist across restarts.",
    );
  if (!process.env.SMTP_HOST)
    warnings.push("SMTP is not configured. Email features will be disabled.");

  if (process.env.NODE_ENV === "production" && !process.env.CRON_SECRET)
    warnings.push(
      "CRON_SECRET is not set. Cron endpoints will reject all requests.",
    );

  if (warnings.length > 0) {
    for (const warning of warnings) {
      logger.warn(`[Env] ${warning}`);
    }
  } else {
    logger.info("[Env] Environment validation passed");
  }

  return result.data;
}

export const env = validateOnStartup();

export const config = {
  googleClientId: env.GOOGLE_CLIENT_ID,
  googleClientSecret: env.GOOGLE_CLIENT_SECRET,
  googleRefreshToken: env.GOOGLE_REFRESH_TOKEN,
  rootFolderId: env.NEXT_PUBLIC_ROOT_FOLDER_ID,

  nextAuthSecret: env.NEXTAUTH_SECRET,
  nextAuthUrl: env.NEXTAUTH_URL,
  shareSecretKey: env.SHARE_SECRET_KEY,
  adminEmails: (env.ADMIN_EMAILS || "").split(",").filter(Boolean),
  adminPassword: env.ADMIN_PASSWORD,
  adminPasswordHash: env.ADMIN_PASSWORD_HASH,

  redisUrl: env.REDIS_URL,
  databaseUrl: env.DATABASE_URL,

  storageLimitGb: env.STORAGE_LIMIT_GB
    ? Number(env.STORAGE_LIMIT_GB) || null
    : null,
  storageWarningThreshold: env.STORAGE_WARNING_THRESHOLD
    ? parseFloat(env.STORAGE_WARNING_THRESHOLD)
    : 0.9,

  isEmailEnabled: !!(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS),
  isDatabaseEnabled: !!env.DATABASE_URL,
  tmdbApiKey: env.TMDB_API_KEY,
  storageProvider: env.STORAGE_PROVIDER,

  isDiscordNotificationEnabled: !!(
    env.NOTIFY_DISCORD_WEBHOOK && env.NOTIFY_DISCORD_WEBHOOK.trim()
  ),
  isTelegramNotificationEnabled: !!(
    env.NOTIFY_TELEGRAM_BOT_TOKEN &&
    env.NOTIFY_TELEGRAM_BOT_TOKEN.trim() &&
    env.NOTIFY_TELEGRAM_CHAT_ID &&
    env.NOTIFY_TELEGRAM_CHAT_ID.trim()
  ),

  isS3StorageEnabled: !!env.STORAGE_S3_BUCKET && env.STORAGE_PROVIDER === "s3",
  isWebDavStorageEnabled:
    !!env.STORAGE_WEBDAV_URL && env.STORAGE_PROVIDER === "webdav",
};
