import { createHmac } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { db } from "@/lib/db";
import { getLocalStorageAuthSecret } from "@/lib/local-auth-secret";
import { memoryCache } from "@/lib/memory-cache";

/**
 * Tokens proving that a visitor entered a folder password or the local
 * storage password. Each carries a fingerprint of that password, so changing
 * or removing the password ends the access it gave.
 */

const FOLDER_AUDIENCE = "folder";
const LOCAL_AUDIENCE = "local-storage";
const STREAM_AUDIENCE = "stream";
const LOCAL_FOLDER_ID = "local-storage:";
export const FOLDER_TOKEN_TTL_S = 60 * 60;
export const LOCAL_TOKEN_TTL_S = 24 * 60 * 60;
/** Long enough to finish a film in an external player. */
const STREAM_TOKEN_TTL_S = 6 * 60 * 60;

export const FOLDER_PASSWORD_CACHE_PREFIX = "auth:folder-password:";
const FOLDER_PASSWORD_CACHE_MS = 10_000;

function folderSecret(): Uint8Array {
  return new TextEncoder().encode(process.env.SHARE_SECRET_KEY!);
}

function fingerprint(secret: Uint8Array, password: string): string {
  return createHmac("sha256", secret).update(password).digest("base64url");
}

export async function issueFolderToken(
  folderId: string,
  passwordHash: string,
): Promise<string> {
  const secret = folderSecret();
  return new SignJWT({ folderId, pwd: fingerprint(secret, passwordHash) })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(FOLDER_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${FOLDER_TOKEN_TTL_S}s`)
    .sign(secret);
}

async function currentFolderPassword(folderId: string): Promise<string | null> {
  const cacheKey = `${FOLDER_PASSWORD_CACHE_PREFIX}${folderId}`;
  const cached = memoryCache.get<string>(cacheKey);
  if (cached) return cached;
  const row = await db.protectedFolder.findUnique({ where: { folderId } });
  if (row?.password) {
    memoryCache.set(cacheKey, row.password, FOLDER_PASSWORD_CACHE_MS);
  }
  return row?.password ?? null;
}

/** The folder a token unlocks, or null when it no longer unlocks anything. */
export async function readFolderToken(token: string): Promise<string | null> {
  try {
    const secret = folderSecret();
    const { payload } = await jwtVerify(token, secret, {
      audience: FOLDER_AUDIENCE,
    });
    if (typeof payload.folderId !== "string") return null;
    const password = await currentFolderPassword(payload.folderId);
    return password && payload.pwd === fingerprint(secret, password)
      ? payload.folderId
      : null;
  } catch {
    return null;
  }
}

/**
 * Opens one file without cookies, for players such as VLC. Only issued after
 * the full access check of the download service.
 */
export async function issueStreamToken(fileId: string): Promise<string> {
  return new SignJWT({ fileId })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(STREAM_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${STREAM_TOKEN_TTL_S}s`)
    .sign(folderSecret());
}

export async function isStreamTokenFor(
  token: string,
  fileId: string,
): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(token, folderSecret(), {
      audience: STREAM_AUDIENCE,
    });
    return payload.fileId === fileId;
  } catch {
    return false;
  }
}

/** Whether local storage is locked, and the password (hash) that opens it. */
export async function getLocalStorageLock(): Promise<{
  locked: boolean;
  password: string | null;
}> {
  const { getAppConfig } = await import("@/lib/app-config");
  const [config, folder] = await Promise.all([
    getAppConfig(),
    db.protectedFolder.findUnique({ where: { folderId: LOCAL_FOLDER_ID } }),
  ]);
  const configPassword = config.localStorageAuthEnabled
    ? config.localStoragePassword
    : "";
  return {
    locked: config.localStorageAuthEnabled || !!folder,
    password: folder?.password || configPassword || null,
  };
}

export async function issueLocalUnlockToken(
  secret: Uint8Array,
  password: string,
): Promise<string> {
  return new SignJWT({ pwd: fingerprint(secret, password) })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(LOCAL_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${LOCAL_TOKEN_TTL_S}s`)
    .sign(secret);
}

export async function isLocalUnlockValid(token: string): Promise<boolean> {
  const secret = getLocalStorageAuthSecret();
  if (!secret) return false;
  try {
    const { payload } = await jwtVerify(token, secret, {
      audience: LOCAL_AUDIENCE,
    });
    const { password } = await getLocalStorageLock();
    return !!password && payload.pwd === fingerprint(secret, password);
  } catch {
    return false;
  }
}

/**
 * Whether the browser reached us over HTTPS. A `Secure` cookie on a plain
 * HTTP address (a home network) is dropped by the browser.
 */
export function isHttpsRequest(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  const protocol = forwarded
    ? forwarded.split(",")[0].trim()
    : new URL(request.url).protocol.replace(":", "");
  return protocol === "https";
}
