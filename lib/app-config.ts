import { db } from "@/lib/db";
import { kv } from "@/lib/kv";
import { logger } from "@/lib/logger";
import bcrypt from "bcryptjs";
import {
  APP_CONFIG_KEY,
  appConfigSchema,
  publicAppConfigSchema,
  DEFAULT_APP_CONFIG,
  type AppConfig,
  type AppConfigUpdate,
  type PublicAppConfig,
} from "@/lib/app-config.shared";
const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d{2}\$/;

let configWriteLock: Promise<unknown> = Promise.resolve();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Used when the stored config cannot be read: the admin may have turned these
// restrictions on, so the plain defaults would silently lift them.
const LOCKED_DOWN_CONFIG: AppConfig = {
  ...DEFAULT_APP_CONFIG,
  disableGuestLogin: true,
  localStorageAuthEnabled: true,
};

function parseStoredConfigValue(value: string | null | undefined): AppConfig {
  if (!value) {
    return DEFAULT_APP_CONFIG;
  }

  try {
    const config = parseCachedConfigValue(JSON.parse(value));
    if (config) return config;
  } catch {
    // Not JSON: handled below.
  }
  logger.error("[AppConfig] Stored config is unreadable, locking down");
  return LOCKED_DOWN_CONFIG;
}

function parseCachedConfigValue(value: unknown): AppConfig | null {
  if (!isRecord(value)) {
    return null;
  }

  const result = appConfigSchema.safeParse({
    ...DEFAULT_APP_CONFIG,
    ...value,
  });

  return result.success ? result.data : null;
}

export function isHashedLocalStoragePassword(value: string): boolean {
  return BCRYPT_HASH_PATTERN.test(value);
}

export function sanitizeAdminAppConfig(config: AppConfig): AppConfig {
  return {
    ...config,
    localStoragePassword: "",
  };
}

export async function getAppConfig(): Promise<AppConfig> {
  try {
    const cached = parseCachedConfigValue(await kv.get(APP_CONFIG_KEY));
    if (cached) {
      return cached;
    }
  } catch (err) {
    logger.warn({ err }, "[AppConfig] KV read failed, using database");
  }

  const configEntry = await db.adminConfig.findUnique({
    where: { key: APP_CONFIG_KEY },
  });

  const config = parseStoredConfigValue(configEntry?.value);
  try {
    await kv.set(APP_CONFIG_KEY, config);
  } catch (err) {
    logger.warn({ err }, "[AppConfig] KV write failed, config not cached");
  }

  return config;
}

export async function getPublicAppConfig(): Promise<PublicAppConfig> {
  const config = await getAppConfig();
  return publicAppConfigSchema.parse(config);
}

export async function updateAppConfig(
  update: AppConfigUpdate,
): Promise<AppConfig> {
  const result = configWriteLock.then(() => doUpdate(update));
  configWriteLock = result.catch(() => {});
  return result;
}

async function doUpdate(update: AppConfigUpdate): Promise<AppConfig> {
  const currentConfig = await getAppConfig();
  const normalizedUpdate = { ...update };

  if (typeof normalizedUpdate.localStoragePassword === "string") {
    const trimmedPassword = normalizedUpdate.localStoragePassword.trim();

    if (!trimmedPassword) {
      normalizedUpdate.localStoragePassword = "";
    } else if (!isHashedLocalStoragePassword(trimmedPassword)) {
      normalizedUpdate.localStoragePassword = await bcrypt.hash(
        trimmedPassword,
        10,
      );
    } else {
      normalizedUpdate.localStoragePassword = trimmedPassword;
    }
  }

  const nextConfig = appConfigSchema.parse({
    ...currentConfig,
    ...normalizedUpdate,
  });

  await db.adminConfig.upsert({
    where: { key: APP_CONFIG_KEY },
    update: { value: JSON.stringify(nextConfig) },
    create: { key: APP_CONFIG_KEY, value: JSON.stringify(nextConfig) },
  });

  await kv.set(APP_CONFIG_KEY, nextConfig);

  return nextConfig;
}

export {
  APP_CONFIG_KEY,
  appConfigSchema,
  appConfigUpdateSchema,
  publicAppConfigSchema,
  DEFAULT_APP_CONFIG,
} from "@/lib/app-config.shared";
export type { AppConfig, AppConfigUpdate, PublicAppConfig };
