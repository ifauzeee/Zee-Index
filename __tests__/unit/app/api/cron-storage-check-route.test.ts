import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockGetStorageDetails,
  mockSendMail,
  mockFormatBytes,
  mockKvGet,
  mockKvSet,
  mockKvAcquireLock,
  mockKvRenewLock,
  mockKvReleaseLock,
} = vi.hoisted(() => ({
  mockGetStorageDetails: vi.fn(),
  mockSendMail: vi.fn(),
  mockFormatBytes: vi.fn(),
  mockKvGet: vi.fn(),
  mockKvSet: vi.fn(),
  mockKvAcquireLock: vi.fn(),
  mockKvRenewLock: vi.fn(),
  mockKvReleaseLock: vi.fn(),
}));

vi.mock("@/lib/drive", () => ({ getStorageDetails: mockGetStorageDetails }));
vi.mock("@/lib/mailer", () => ({ sendMail: mockSendMail }));
vi.mock("@/lib/utils", () => ({ formatBytes: mockFormatBytes }));
vi.mock("@/lib/kv", () => ({
  kv: {
    get: mockKvGet,
    set: mockKvSet,
    acquireLock: mockKvAcquireLock,
    renewLock: mockKvRenewLock,
    releaseLock: mockKvReleaseLock,
  },
}));

import { GET } from "@/app/api/cron/storage-check/route";

function createCronRequest(authHeader?: string) {
  return new NextRequest("http://localhost:3000/api/cron/storage-check", {
    headers: authHeader ? { authorization: authHeader } : undefined,
  });
}

describe("app/api/cron/storage-check route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "cron-secret-test";
    process.env.STORAGE_WARNING_THRESHOLD = "0.9";
    process.env.ADMIN_EMAILS = "admin1@example.com, admin2@example.com";
    mockFormatBytes.mockImplementation((value: number) => value + "B");
    mockSendMail.mockResolvedValue(true);
    mockKvGet.mockResolvedValue(null);
    mockKvSet.mockResolvedValue("OK");
    mockKvAcquireLock.mockResolvedValue(true);
    mockKvRenewLock.mockResolvedValue(true);
    mockKvReleaseLock.mockResolvedValue(true);
  });

  it("returns 401 when authorization header is invalid", async () => {
    const response = await GET(createCronRequest());
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: "Unauthorized",
    });
  });

  it("returns 503 when CRON_SECRET is not configured", async () => {
    delete process.env.CRON_SECRET;
    const response = await GET(createCronRequest("Bearer any-token"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "CRON_SECRET is not configured",
    });
  });

  it("returns safe message when usage is below threshold", async () => {
    mockGetStorageDetails.mockResolvedValue({ usage: 10, limit: 100 });
    const response = await GET(
      createCronRequest("Bearer " + process.env.CRON_SECRET),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      message: "Kapasitas penyimpanan masih aman.",
    });
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it("skips sending warning when one was sent recently", async () => {
    mockGetStorageDetails.mockResolvedValue({ usage: 95, limit: 100 });
    mockKvGet.mockImplementation((key: string) =>
      key === "zee-index:storage-warning-sent"
        ? Promise.resolve(Date.now().toString())
        : Promise.resolve(null),
    );
    const response = await GET(
      createCronRequest("Bearer " + process.env.CRON_SECRET),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      message: "Peringatan sudah dikirim baru-baru ini.",
    });
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it.each([
    ["zero", { usage: 10, limit: 0 }],
    ["missing", { usage: 10, limit: undefined }],
  ])(
    "does not treat a %s storage limit as full and skips sending a warning",
    async (_label, details) => {
      mockGetStorageDetails.mockResolvedValue(details);
      const response = await GET(
        createCronRequest("Bearer " + process.env.CRON_SECRET),
      );
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        success: true,
        message: "Kapasitas penyimpanan masih aman.",
      });
      expect(mockSendMail).not.toHaveBeenCalled();
    },
  );

  it("sends warning email when usage is above threshold and no recent warning", async () => {
    mockGetStorageDetails.mockResolvedValue({ usage: 95, limit: 100 });
    const response = await GET(
      createCronRequest("Bearer " + process.env.CRON_SECRET),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      message: "Peringatan kapasitas terkirim.",
    });
    expect(mockSendMail).toHaveBeenCalledTimes(1);
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["admin1@example.com", "admin2@example.com"],
      }),
    );
    expect(mockKvSet).toHaveBeenCalledWith(
      "zee-index:storage-warning-sent",
      expect.any(Number),
    );
  });

  it("tries again next time when the warning could not be e-mailed", async () => {
    mockGetStorageDetails.mockResolvedValue({ usage: 95, limit: 100 });
    mockSendMail.mockResolvedValue(false);
    const response = await GET(
      createCronRequest("Bearer " + process.env.CRON_SECRET),
    );
    expect(response.status).toBe(502);
    expect(mockKvSet).not.toHaveBeenCalled();
  });

  it("returns 500 when no admin emails are configured", async () => {
    process.env.ADMIN_EMAILS = "";
    mockGetStorageDetails.mockResolvedValue({ usage: 95, limit: 100 });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await GET(
      createCronRequest("Bearer " + process.env.CRON_SECRET),
    );
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Gagal memproses pemeriksaan penyimpanan.",
    });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("skips when a previous run still holds the cron lock", async () => {
    mockKvAcquireLock.mockResolvedValue(false);
    const response = await GET(
      createCronRequest("Bearer " + process.env.CRON_SECRET),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      skipped: true,
      message: "Pemeriksaan penyimpanan sebelumnya masih berjalan.",
    });
    expect(mockGetStorageDetails).not.toHaveBeenCalled();
    expect(mockSendMail).not.toHaveBeenCalled();
  });
});
