import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockKvGet, mockIsRestricted } = vi.hoisted(() => ({
  mockIsRestricted: vi.fn(),
  mockKvGet: vi.fn(),
}));

vi.mock("@/lib/kv", () => ({
  kv: {
    get: mockKvGet,
  },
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
import { MANUAL_DRIVES_KEY } from "@/lib/manual-drives";

function makeRequest() {
  return new NextRequest("http://localhost:3000/api/manual-drives");
}

describe("app/api/manual-drives route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsRestricted.mockResolvedValue(false);
  });

  it("returns sanitized manual drives", async () => {
    mockKvGet.mockResolvedValue([
      {
        id: "drive_1",
        name: "Drive One",
        isProtected: true,
        password: "secret-hash",
      },
      { id: "", name: "Invalid Drive" },
      { id: "drive-2", name: "Drive Two" },
    ]);

    const response = await GET(makeRequest());

    expect(mockKvGet).toHaveBeenCalledWith(MANUAL_DRIVES_KEY);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      { id: "drive_1", name: "Drive One", isProtected: true },
      { id: "drive-2", name: "Drive Two" },
    ]);
  });

  it("leaves out drives the caller may not open", async () => {
    mockKvGet.mockResolvedValue([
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
    mockKvGet.mockRejectedValue(new Error("redis down"));

    const response = await GET(makeRequest());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Failed to fetch manual drives",
    });
  });
});
