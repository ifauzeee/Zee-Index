/**
 * Public origin for absolute URLs built on the server. Behind a proxy or in
 * a standalone deployment bound to 127.0.0.1, request.url carries the
 * internal origin (http://localhost:<port>), so redirects built from it
 * send browsers to localhost. NEXTAUTH_URL is the configured public origin
 * and wins whenever it is set.
 */
export function getServerBaseUrl(requestUrl?: string): string {
  const configured = process.env.NEXTAUTH_URL?.replace(/\/$/, "");
  if (configured) {
    // A localhost NEXTAUTH_URL is the local-dev default, not a public
    // origin; the request origin is more accurate then.
    const host = new URL(configured).hostname;
    const isLocal = host === "localhost" || host === "127.0.0.1";
    if (!isLocal || !requestUrl) return configured;
  }
  if (requestUrl) return new URL(requestUrl).origin;
  return "http://localhost:3000";
}
