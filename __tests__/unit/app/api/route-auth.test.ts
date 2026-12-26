// @vitest-environment node
import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/auth", () => ({ auth: async () => null, handlers: {} }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/kv", () => ({ kv: {} }));
// Cron routes compare a bearer token with this.
vi.stubEnv("CRON_SECRET", "cron-secret-for-this-test");

/** Operations that answer a visitor who is not signed in. Adding one here
 *  means the handler does its own checks. */
const PUBLIC = [
  "GET audio-cover",
  "GET auth/local/check",
  "GET auth/me",
  "GET auth/status",
  "GET config/public",
  "GET datausage",
  "GET docs",
  "GET docs/openapi",
  "GET download",
  "HEAD download",
  "GET download/link",
  "GET file-request/[token]",
  "POST file-request/upload",
  "GET files",
  "GET folderpath",
  "GET health",
  "GET manual-drives",
  "GET metadata",
  "GET og",
  "GET proxy-image",
  "GET search",
  "GET setup/status",
  "POST setup/prepare",
  "POST setup/finish",
  "GET storage-details",
  "POST admin/analytics/track",
  "POST auth/folder",
  "POST auth/local/logout",
  "POST auth/local/unlock",
  "POST share/track",
];

const API_DIR = join(process.cwd(), "app", "api");
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as const;
type Handler = (request: NextRequest, context: object) => Promise<Response>;

const operations = (
  await Promise.all(
    readdirSync(API_DIR, { recursive: true, encoding: "utf8" })
      .filter((file) => /(^|[\\/])route\.tsx?$/.test(file))
      // NextAuth's own handlers are the sign-in itself.
      .filter((file) => !file.includes("[...nextauth]"))
      .map(async (file) => {
        const route = (await import(join(API_DIR, file))) as Record<
          string,
          Handler
        >;
        const path = relative(API_DIR, join(API_DIR, file))
          .split(sep)
          .slice(0, -1)
          .join("/");
        return METHODS.filter((method) => method in route).map((method) => ({
          name: `${method} ${path}`,
          method,
          handler: route[method],
        }));
      }),
  )
).flat();

describe("API routes without a session", () => {
  it.each(operations.filter(({ name }) => !PUBLIC.includes(name)))(
    "$name is refused",
    async ({ name, method, handler }) => {
      const request = new NextRequest(
        `http://localhost/api/${name.split(" ")[1]}`,
        { method },
      );
      const response = await handler(request, { params: {} });
      expect([401, 403]).toContain(response.status);
    },
  );

  it("lists only operations that exist as public", () => {
    const names = operations.map(({ name }) => name);
    expect(PUBLIC.filter((name) => !names.includes(name))).toEqual([]);
  });
});
