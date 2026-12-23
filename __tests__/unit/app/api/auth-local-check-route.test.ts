import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockIsLocalUnlockValid } = vi.hoisted(() => ({
  mockIsLocalUnlockValid: vi.fn(),
}));

vi.mock("@/lib/api-middleware", () => ({
  createPublicRoute: (handler: (ctx: any) => Promise<Response>) => {
    return async (request: NextRequest) => handler({ request });
  },
}));

vi.mock("@/lib/unlock-tokens", () => ({
  isLocalUnlockValid: mockIsLocalUnlockValid,
}));

import { GET } from "@/app/api/auth/local/check/route";

async function check(cookie?: string) {
  const response = await GET(
    new NextRequest("http://localhost:3000", {
      headers: cookie ? { Cookie: `local_storage_token=${cookie}` } : undefined,
    }),
  );
  expect(response.status).toBe(200);
  return (await response.json()).authenticated;
}

describe("app/api/auth/local/check route", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns authenticated true when the token is valid", async () => {
    mockIsLocalUnlockValid.mockResolvedValue(true);
    expect(await check("valid")).toBe(true);
    expect(mockIsLocalUnlockValid).toHaveBeenCalledWith("valid");
  });

  it("returns authenticated false when the token is not valid", async () => {
    mockIsLocalUnlockValid.mockResolvedValue(false);
    expect(await check("expired")).toBe(false);
  });

  it("returns authenticated false when no cookie", async () => {
    expect(await check()).toBe(false);
  });
});
