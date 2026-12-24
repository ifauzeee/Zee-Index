/**
 * Public origin for absolute URLs built on the server. Behind a proxy or in
 * a standalone deployment bound to 127.0.0.1, request.url carries the
 * internal origin (http://localhost:<port>), so redirects built from it
 * send browsers to localhost. NEXTAUTH_URL is the configured public origin
 * and wins whenever it is set.
 */
export function getServerBaseUrl(requestUrl?: string): string {
  if (process.env.NEXTAUTH_URL) {
    return process.env.NEXTAUTH_URL.replace(/\/$/, "");
  }
  if (requestUrl) return new URL(requestUrl).origin;
  return "http://localhost:3000";
}
