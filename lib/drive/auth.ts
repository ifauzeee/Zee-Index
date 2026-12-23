import { kv } from "@/lib/kv";
import { getAppCredentials } from "@/lib/config";
import {
  REDIS_KEYS,
  REDIS_TTL,
  ERROR_MESSAGES,
  GOOGLE_OAUTH_TOKEN_URL,
} from "@/lib/constants";
import { RequestError } from "@/lib/errors";
import { logger } from "@/lib/logger";

export async function invalidateAccessToken() {
  const keys = new Set<string>([REDIS_KEYS.ACCESS_TOKEN]);

  try {
    const creds = await getAppCredentials();
    if (creds?.refreshToken) {
      keys.add(
        `${REDIS_KEYS.ACCESS_TOKEN}:${creds.refreshToken.substring(0, 10)}`,
      );
    }
  } catch (e) {
    logger.warn({ err: e }, "Failed to resolve access token cache key");
  }

  try {
    const matchingKeys = await kv.scanKeys(`${REDIS_KEYS.ACCESS_TOKEN}*`);
    for (const key of matchingKeys) {
      keys.add(key);
    }
  } catch (e) {
    logger.warn({ err: e }, "Failed to scan access token cache keys");
  }

  await kv.del(...keys);
}

// Requests that find the token expired share one refresh.
const refreshes = new Map<string, Promise<string>>();

export async function getAccessToken(): Promise<string> {
  const creds = await getAppCredentials();
  if (!creds) {
    throw new RequestError(ERROR_MESSAGES.APP_NOT_CONFIGURED, {
      status: 503,
      code: "DRIVE_NOT_CONFIGURED",
    });
  }

  const dynamicCacheKey = `${REDIS_KEYS.ACCESS_TOKEN}:${creds.refreshToken.substring(0, 10)}`;

  try {
    const cachedToken: string | null = await kv.get(dynamicCacheKey);
    if (cachedToken) {
      return cachedToken;
    }
  } catch (e) {
    logger.error({ err: e }, "Failed to get cached access token");
  }

  const running = refreshes.get(dynamicCacheKey);
  if (running) return running;
  const refresh = refreshAccessToken(creds, dynamicCacheKey).finally(() =>
    refreshes.delete(dynamicCacheKey),
  );
  refreshes.set(dynamicCacheKey, refresh);
  return refresh;
}

async function refreshAccessToken(
  creds: { clientId: string; clientSecret: string; refreshToken: string },
  dynamicCacheKey: string,
): Promise<string> {
  const bodyParams = new URLSearchParams({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    refresh_token: creds.refreshToken,
    grant_type: "refresh_token",
  });

  const response = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: bodyParams,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    // A proxy or an outage can answer with HTML.
    const errorData: { error?: string; error_description?: string } =
      await response.json().catch(() => ({}));
    logger.error(
      { error: errorData.error, status: response.status },
      "OAuth token refresh failed",
    );

    if (errorData.error === ERROR_MESSAGES.INVALID_GRANT) {
      await kv.del(dynamicCacheKey);
      throw new RequestError(ERROR_MESSAGES.SESSION_EXPIRED, {
        status: 503,
        code: "DRIVE_SESSION_EXPIRED",
      });
    }

    throw new Error(errorData.error_description || ERROR_MESSAGES.AUTH_FAILED);
  }

  const tokenData: { access_token: string; expires_in: number } =
    await response.json();

  try {
    await kv.set(dynamicCacheKey, tokenData.access_token, {
      ex: REDIS_TTL.ACCESS_TOKEN,
    });
    logger.debug("Access token refreshed successfully");
  } catch (e) {
    logger.error({ err: e }, "Failed to cache access token");
  }

  return tokenData.access_token;
}
