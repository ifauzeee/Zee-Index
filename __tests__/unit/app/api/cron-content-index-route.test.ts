import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockReindexDrive,
  mockIndexAllPendingContent,
  mockKvAcquireLock,
  mockKvRenewLock,
  mockKvReleaseLock,
} = vi.hoisted(() => ({
  mockReindexDrive: vi.fn(),
  mockIndexAllPendingContent: vi.fn(),
  mockKvAcquireLock: vi.fn(),
  mockKvRenewLock: vi.fn(),
  mockKvReleaseLock: vi.fn(),
}));

vi.mock("@/lib/search/indexer", () => ({
  indexAllPendingContent: mockIndexAllPendingContent,
}));

vi.mock("@/lib/search-index", () => ({ reindexDrive: mockReindexDrive }));

vi.mock("@/lib/kv", () => ({
  kv: {
    acquireLock: mockKvAcquireLock,
    renewLock: mockKvRenewLock,
    releaseLock: mockKvReleaseLock,
  },
}));

import { GET } from "@/app/api/cron/content-index/route";

function createCronRequest(authHeader?: string) {
  return new NextRequest("http://localhost:3000/api/cron/content-index", {
    headers: authHeader ? { authorization: authHeader } : undefined,
  });
}

describe("app/api/cron/content-index route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "cron-secret-test";
    mockKvAcquireLock.mockResolvedValue(true);
    mockKvRenewLock.mockResolvedValue(true);
    mockKvReleaseLock.mockResolvedValue(true);
    mockReindexDrive.mockResolvedValue({ indexed: 20, failed: 0 });
    mockIndexAllPendingContent.mockResolvedValue({
      indexed: 10,
      skipped: 2,
      failed: 0,
    });
  });

  it("returns 401 when authorization header is missing", async () => {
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

  it("returns success and counts when every indexing attempt succeeds", async () => {
    const response = await GET(
      createCronRequest(`Bearer ${process.env.CRON_SECRET}`),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      indexed: 10,
      skipped: 2,
      failed: 0,
    });
  });

  it("lists Drive files before extracting their content", async () => {
    mockReindexDrive.mockResolvedValue({ indexed: 0, failed: 1 });

    const response = await GET(
      createCronRequest(`Bearer ${process.env.CRON_SECRET}`),
    );

    expect(mockReindexDrive.mock.invocationCallOrder[0]).toBeLessThan(
      mockIndexAllPendingContent.mock.invocationCallOrder[0],
    );
    // A failed listing must not look like a clean run.
    expect(response.status).toBe(503);
  });

  it("returns 503 when indexing has partial failures", async () => {
    mockIndexAllPendingContent.mockResolvedValue({
      indexed: 8,
      skipped: 1,
      failed: 1,
    });

    const response = await GET(
      createCronRequest(`Bearer ${process.env.CRON_SECRET}`),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      indexed: 8,
      skipped: 1,
      failed: 1,
    });
  });

  it("skips when a previous run still holds the cron lock", async () => {
    mockKvAcquireLock.mockResolvedValue(false);

    const response = await GET(
      createCronRequest(`Bearer ${process.env.CRON_SECRET}`),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      skipped: true,
    });
    expect(mockIndexAllPendingContent).not.toHaveBeenCalled();
  });

  it("returns 500 when indexAllPendingContent throws", async () => {
    mockIndexAllPendingContent.mockRejectedValue(
      new Error("Database connection failed"),
    );
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await GET(
      createCronRequest(`Bearer ${process.env.CRON_SECRET}`),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({
      error: "Content indexing failed.",
    });
    expect(errorSpy).toHaveBeenCalled();

    errorSpy.mockRestore();
  });
});
