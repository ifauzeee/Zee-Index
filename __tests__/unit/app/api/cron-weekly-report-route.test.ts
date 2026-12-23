import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockCount,
  mockFindMany,
  mockSendMail,
  mockFormatBytes,
  mockKvAcquireLock,
  mockKvRenewLock,
  mockKvReleaseLock,
} = vi.hoisted(() => ({
  mockCount: vi.fn(),
  mockFindMany: vi.fn(),
  mockSendMail: vi.fn(),
  mockFormatBytes: vi.fn(),
  mockKvAcquireLock: vi.fn(),
  mockKvRenewLock: vi.fn(),
  mockKvReleaseLock: vi.fn(),
}));

vi.mock("@/lib/kv", () => ({
  kv: {
    acquireLock: mockKvAcquireLock,
    renewLock: mockKvRenewLock,
    releaseLock: mockKvReleaseLock,
  },
}));
vi.mock("@/lib/db", () => ({
  db: { activityLog: { count: mockCount, findMany: mockFindMany } },
}));
vi.mock("@/lib/mailer", () => ({ sendMail: mockSendMail }));
vi.mock("@/lib/utils", () => ({ formatBytes: mockFormatBytes }));

import { GET } from "@/app/api/cron/weekly-report/route";

function createCronRequest(authHeader?: string) {
  return new NextRequest("http://localhost:3000/api/cron/weekly-report", {
    headers: authHeader ? { authorization: authHeader } : undefined,
  });
}

describe("app/api/cron/weekly-report route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "cron-secret-test";
    process.env.ADMIN_EMAILS = "admin@example.com";
    mockFormatBytes.mockImplementation((value: number) => value + "B");
    mockCount.mockResolvedValue(0);
    mockFindMany.mockResolvedValue([]);
    mockSendMail.mockResolvedValue(true);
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

  it("returns no-admin message when admin emails are not configured", async () => {
    process.env.ADMIN_EMAILS = " , ";
    const response = await GET(
      createCronRequest("Bearer " + process.env.CRON_SECRET),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      message: "Tidak ada admin untuk dikirimi laporan.",
    });
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it("sends weekly report email with summarized activity", async () => {
    mockCount.mockResolvedValue(7);
    mockFindMany.mockResolvedValue([
      { itemSize: "100" },
      { itemSize: "50" },
      { itemSize: null },
      { itemSize: "unknown" },
    ]);
    const response = await GET(
      createCronRequest("Bearer " + process.env.CRON_SECRET),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      message: "Laporan mingguan berhasil dikirim.",
    });
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["admin@example.com"],
        subject: "Laporan Aktivitas Mingguan Zee Index",
      }),
    );
    expect(mockFormatBytes).toHaveBeenCalledWith(150);
    const { html } = mockSendMail.mock.calls[0][0];
    expect(html).toContain("4 file");
    expect(html).toContain("7 file");
  });

  it("reports a report that could not be e-mailed", async () => {
    mockSendMail.mockResolvedValue(false);
    const response = await GET(
      createCronRequest("Bearer " + process.env.CRON_SECRET),
    );
    expect(response.status).toBe(502);
  });

  it("returns 500 when report generation fails", async () => {
    mockCount.mockRejectedValue(new Error("database down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await GET(
      createCronRequest("Bearer " + process.env.CRON_SECRET),
    );
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Gagal memproses laporan.",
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
      message: "Laporan mingguan sebelumnya masih dibuat.",
    });
    expect(mockCount).not.toHaveBeenCalled();
    expect(mockSendMail).not.toHaveBeenCalled();
  });
});
