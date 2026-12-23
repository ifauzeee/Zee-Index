import type { StorageProvider } from "./types";
import { S3StorageProvider } from "./s3";
import { WebDavStorageProvider } from "./webdav";
import { DropboxStorageProvider } from "./dropbox";
import { logger } from "@/lib/logger";

/** A refresh token is enough: access tokens are then fetched on demand. */
export function isDropboxConfigured(): boolean {
  return !!(
    process.env.STORAGE_DROPBOX_ACCESS_TOKEN ||
    process.env.STORAGE_DROPBOX_REFRESH_TOKEN
  );
}

let cached: StorageProvider | null | undefined;

/** Reset the cached provider so the next call re-reads env vars. */
export function invalidateActiveProvider(): void {
  cached = undefined;
}

export function getActiveProvider(): StorageProvider | null {
  if (cached !== undefined) return cached;
  const provider = (process.env.STORAGE_PROVIDER || "google-drive").trim();
  try {
    if (provider === "s3") {
      if (!process.env.STORAGE_S3_BUCKET) return (cached = null);
      return (cached = new S3StorageProvider());
    }
    if (provider === "webdav") {
      if (!process.env.STORAGE_WEBDAV_URL) return (cached = null);
      return (cached = new WebDavStorageProvider());
    }
    if (provider === "dropbox") {
      if (!isDropboxConfigured()) return (cached = null);
      return (cached = new DropboxStorageProvider());
    }
  } catch (err) {
    logger.error({ err, provider }, "[Storage] Provider could not start");
    return (cached = null);
  }
  return (cached = null);
}

export function isProviderId(id: string): boolean {
  const provider = getActiveProvider();
  return !!provider && id.startsWith(provider.idPrefix);
}
