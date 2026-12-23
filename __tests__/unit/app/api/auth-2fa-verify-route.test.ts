import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockGetTwoFactorState } = vi.hoisted(() => ({
  mockGetTwoFactorState: vi.fn(),
}));
const { mockVerify, mockKvGet, mockKvDel, mockEnableTwoFactor, routeOptions } =
  vi.hoisted(() => ({
    mockVerify: vi.fn(),
    mockKvGet: vi.fn(),
    mockKvDel: vi.fn(),
    mockEnableTwoFactor: vi.fn(),
    routeOptions: { current: undefined as unknown },
  }));

vi.mock("@/lib/api-middleware", () => ({
  createUserRoute: (
    handler: (ctx: any) => Promise<Response>,
    options?: { bodySchema?: { safeParse: (v: unknown) => any } },
  ) => {
    routeOptions.current = options;
    return async (request: NextRequest) => {
      let body = {};
      if (options?.bodySchema) {
        const raw = await request.json();
        const parsed = options.bodySchema.safeParse(raw);
        if (!parsed.success) {
          return Response.json({ error: "Invalid request." }, { status: 400 });
        }
        body = parsed.data;
      }
      return handler({
        request,
        body,
        session: { user: { email: "user@test.com" } },
      });
    };
  },
}));

vi.mock("otplib", () => ({
  verify: mockVerify,
}));

vi.mock("@/lib/kv", () => ({
  kv: { get: mockKvGet, del: mockKvDel },
}));

vi.mock("@/lib/credentials", () => ({
  enableTwoFactor: mockEnableTwoFactor,
  getTwoFactorState: mockGetTwoFactorState,
}));

import { POST } from "@/app/api/auth/2fa/verify/route";

describe("app/api/auth/2fa/verify route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetTwoFactorState.mockResolvedValue({ enabled: false, secret: null });
    mockKvGet.mockResolvedValue({
      secret: "stored-secret",
      recoveryCodeHashes: ["hash"],
    });
    mockVerify.mockResolvedValue({
      valid: true,
      delta: 0,
      epoch: 0,
      timeStep: 1,
    });
    mockKvDel.mockResolvedValue(1);
    mockEnableTwoFactor.mockResolvedValue(undefined);
  });

  it("verifies 2FA token successfully", async () => {
    const response = await POST(
      new NextRequest("http://localhost:3000", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: "123456" }),
      }),
    );

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.success).toBe(true);
    expect(mockEnableTwoFactor).toHaveBeenCalledWith(
      "user@test.com",
      "stored-secret",
      ["hash"],
    );
    expect(mockKvDel).toHaveBeenCalledWith("2fa:secret:temp:user@test.com");
  });

  it("refuses to replace an active device", async () => {
    mockGetTwoFactorState.mockResolvedValue({ enabled: true, secret: "s" });
    const response = await POST(
      new NextRequest("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ token: "123456" }),
      }),
    );
    expect(response.status).toBe(409);
    expect(mockEnableTwoFactor).not.toHaveBeenCalled();
  });

  it("is rate limited once, by the route wrapper's AUTH tier", () => {
    expect(routeOptions.current).toMatchObject({ rateLimit: "AUTH" });
  });

  it("returns 400 when temp secret expired", async () => {
    mockKvGet.mockResolvedValue(null);

    const response = await POST(
      new NextRequest("http://localhost:3000", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: "123456" }),
      }),
    );

    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data.error).toContain("kedaluwarsa");
  });

  it("returns 400 when token is invalid", async () => {
    mockVerify.mockResolvedValue({ valid: false });

    const response = await POST(
      new NextRequest("http://localhost:3000", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: "000000" }),
      }),
    );

    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data.error).toContain("tidak valid");
  });

  it("returns 400 on missing body", async () => {
    const response = await POST(
      new NextRequest("http://localhost:3000", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );

    expect(response.status).toBe(400);
  });

  it("returns 500 on error", async () => {
    mockKvGet.mockRejectedValue(new Error("KV error"));

    const response = await POST(
      new NextRequest("http://localhost:3000", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: "123456" }),
      }),
    );

    expect(response.status).toBe(500);
  });
});
