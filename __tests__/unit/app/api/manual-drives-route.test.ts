import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockFindMany, mockIsRestricted } = vi.hoisted(() => ({
  mockIsRestricted: vi.fn(),
  mockFindMany: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: { manualDrive: { findMany: mockFindMany } },
}));

vi.mock("@/auth", () => ({ auth: vi.fn().mockResolvedValue(null) }));

vi.mock("@/lib/viewer-access", () => ({
  getViewerRestriction: async () => mockIsRestricted,
}));

vi.mock("@/lib/ratelimit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ success: true }),
  createRateLimitResponse: vi.fn().mockReturnValue({ headers: new Headers() }),
}));

import { GET } from "@/app/api/manual-drives/route";

function makeRequest() {
  return new NextRequest("http://localhost:3000/api/manual-drives");
}

describe("app/api/manual-drives route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsRestricted.mockResolvedValue(false);
  });

  it("leaves out drives the caller may not open", async () => {
    mockFindMany.mockResolvedValue([
      { id: "open", name: "Open" },
      { id: "locked", name: "Locked", isProtected: true },
    ]);
    mockIsRestricted.mockImplementation(async (id: string) => id === "locked");

    const response = await GET(makeRequest());

    await expect(response.json()).resolves.toEqual([
      { id: "open", name: "Open" },
    ]);
  });

  it("returns 500 when reading manual drives fails", async () => {
    mockFindMany.mockRejectedValue(new Error("database down"));

    const response = await GET(makeRequest());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Failed to fetch manual drives",
    });
  });
});
