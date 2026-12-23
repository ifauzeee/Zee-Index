import { getAccessToken, invalidateAccessToken } from "./auth";

const REQUEST_TIMEOUT_MS = 15_000;

/** Google reports some rate limits as 403, next to real permission errors. */
async function isRateLimited(response: Response): Promise<boolean> {
  if (response.status === 429) return true;
  if (response.status !== 403) return false;
  const body: { error?: { errors?: { reason?: string }[] } } | null =
    await response
      .clone()
      .json()
      .catch(() => null);
  return !!body?.error?.errors?.some(
    ({ reason }) =>
      reason === "rateLimitExceeded" || reason === "userRateLimitExceeded",
  );
}

/**
 * Each attempt is limited to 15 seconds, including reading the body. Pass
 * `signal` to allow more, for example for file contents.
 */
export async function fetchWithRetry(
  url: string,
  options: RequestInit,
  retries = 5,
  delay = 1000,
): Promise<Response> {
  const originalHeaders = new Headers(options.headers);

  for (let i = 0; i < retries; i++) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: options.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (response.ok) {
        return response;
      }

      if (response.status === 404) {
        return response;
      }

      if (response.status === 401) {
        await invalidateAccessToken();
        const newToken = await getAccessToken();
        originalHeaders.set("Authorization", `Bearer ${newToken}`);
        options.headers = originalHeaders;
        continue;
      }

      if (response.status >= 500 || (await isRateLimited(response))) {
        await new Promise((res) => setTimeout(res, delay * Math.pow(2, i)));
        continue;
      }

      return response;
    } catch (error: unknown) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      // One more try after a timeout; five would keep a page waiting a minute.
      if (i === retries - 1 || options.signal?.aborted || (timedOut && i > 0)) {
        throw error;
      }
      await new Promise((res) => setTimeout(res, delay * Math.pow(2, i)));
    }
  }
  throw new Error("Gagal melakukan fetch setelah beberapa kali percobaan.");
}
