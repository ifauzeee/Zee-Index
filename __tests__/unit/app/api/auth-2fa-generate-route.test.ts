import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockGetTwoFactorState } = vi.hoisted(() => ({
  mockGetTwoFactorState: vi.fn(),
}));
const { mockGenerateSecret, mockGenerateURI, mockQrCode, mockKvSet } =
  vi.hoisted(() => ({
    mockGenerateSecret: vi.fn(),
    mockGenerateURI: vi.fn(),
    mockQrCode: { toDataURL: vi.fn() },
    mockKvSet: vi.fn(),
  }));

vi.mock("@/lib/api-middleware", () => ({
  createUserRoute: (handler: (ctx: any) => Promise<Response>) => {
    return async () =>
      handler({
        session: { user: { email: "user@test.com" } },
      });
  },
}));

vi.mock("otplib", () => ({
  generateSecret: mockGenerateSecret,
  generateURI: mockGenerateURI,
}));

vi.mock("qrcode", () => ({
  default: mockQrCode,
}));

vi.mock("@/lib/kv", () => ({
  kv: { set: mockKvSet },
}));

vi.mock("@/lib/credentials", () => ({
  getTwoFactorState: mockGetTwoFactorState,
  generateRecoveryCodes: () => ({ codes: ["0123456789"], hashes: ["hash"] }),
}));

import { POST } from "@/app/api/auth/2fa/generate/route";

describe("app/api/auth/2fa/generate route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGenerateSecret.mockReturnValue("test-secret-12345");
    mockGenerateURI.mockReturnValue("otpauth://totp/test");
    mockQrCode.toDataURL.mockResolvedValue("data:image/png;base64,qrdata");
    mockKvSet.mockResolvedValue("OK");
    mockGetTwoFactorState.mockResolvedValue({ enabled: false, secret: null });
  });

  it("generates 2FA secret and QR code", async () => {
    const response = await POST(new NextRequest("http://localhost:3000"));

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.secret).toBe("test-secret-12345");
    expect(data.qrCodeDataURL).toBe("data:image/png;base64,qrdata");
    expect(mockKvSet).toHaveBeenCalledWith(
      "2fa:secret:temp:user@test.com",
      { secret: "test-secret-12345", recoveryCodeHashes: ["hash"] },
      { ex: 900 },
    );
    expect(data.recoveryCodes).toEqual(["0123456789"]);
  });

  it("refuses to replace an active device", async () => {
    mockGetTwoFactorState.mockResolvedValue({ enabled: true, secret: "s" });
    const response = await POST(new NextRequest("http://localhost:3000"));
    expect(response.status).toBe(409);
    expect(mockKvSet).not.toHaveBeenCalled();
  });

  it("builds the otpauth URI with the app as issuer and the user as label", async () => {
    await POST(new NextRequest("http://localhost:3000"));

    expect(mockGenerateURI).toHaveBeenCalledWith({
      issuer: "Zee-Index",
      label: "user@test.com",
      secret: "test-secret-12345",
    });
  });

  it("returns 500 on error", async () => {
    mockGenerateSecret.mockImplementation(() => {
      throw new Error("Generation failed");
    });

    const response = await POST(new NextRequest("http://localhost:3000"));

    expect(response.status).toBe(500);
  });
});
