import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";

describe("robots.txt", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(["", "false"])("keeps search engines out for %j", (value) => {
    vi.stubEnv("ALLOW_SEARCH_INDEXING", value);

    expect(robots().rules).toContainEqual({ userAgent: "*", disallow: "/" });
  });

  it("opens the public pages only when asked to", () => {
    vi.stubEnv("ALLOW_SEARCH_INDEXING", "true");

    expect(robots().rules).toMatchObject({
      allow: expect.arrayContaining(["/"]),
      disallow: expect.arrayContaining(["/api/", "/*/admin", "/*/share/"]),
    });
  });
});
