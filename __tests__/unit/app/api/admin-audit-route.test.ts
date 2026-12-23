import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockGetActivityLogs,
  mockGetActivityStats,
  mockDbActivityLogDeleteMany,
  mockKvDel,
  mockLogActivity,
} = vi.hoisted(() => ({
  mockGetActivityLogs: vi.fn(),
  mockGetActivityStats: vi.fn(),
  mockDbActivityLogDeleteMany: vi.fn(),
  mockKvDel: vi.fn(),
  mockLogActivity: vi.fn(),
}));

vi.mock("@/lib/api-middleware", () => ({
  createAdminRoute: (
    handler: (context: {
      request: NextRequest;
      session: unknown;
    }) => Promise<Response>,
  ) => {
    return async (request: NextRequest) =>
      handler({ request, session: { user: { email: "admin@example.com" } } });
  },
}));

vi.mock("@/lib/activityLogger", () => ({
  getActivityLogs: mockGetActivityLogs,
  getActivityStats: mockGetActivityStats,
  logActivity: mockLogActivity,
}));

vi.mock("@/lib/kv", () => ({
  kv: { del: mockKvDel },
}));

vi.mock("@/lib/db", () => ({
  db: { activityLog: { deleteMany: mockDbActivityLogDeleteMany } },
}));

import { GET, DELETE } from "@/app/api/admin/audit/route";

describe("app/api/admin/audit GET", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetActivityLogs.mockResolvedValue([{ id: "1", action: "LOGIN" }]);
    mockGetActivityStats.mockResolvedValue({
      totalLogs: 1,
      byType: { LOGIN: 1 },
      bySeverity: { info: 1 },
      last24Hours: 1,
      last7Days: 1,
    });
  });

  it("returns activity logs", async () => {
    const response = await GET(
      new NextRequest("http://localhost:3000/api/admin/audit"),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      logs: [{ id: "1", action: "LOGIN" }],
      stats: {
        totalLogs: 1,
        byType: { LOGIN: 1 },
        bySeverity: { info: 1 },
        last24Hours: 1,
        last7Days: 1,
      },
    });
  });

  it("returns 500 on error", async () => {
    mockGetActivityLogs.mockRejectedValue(new Error("db error"));
    const response = await GET(
      new NextRequest("http://localhost:3000/api/admin/audit"),
    );
    expect(response.status).toBe(500);
  });
});

describe("app/api/admin/audit DELETE", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDbActivityLogDeleteMany.mockResolvedValue({ count: 5 });
    mockKvDel.mockResolvedValue(undefined);
  });

  it("keeps the last 7 days and records who cleared the rest", async () => {
    const response = await DELETE(
      new NextRequest("http://localhost:3000/api/admin/audit", {
        method: "DELETE",
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ message: "Logs cleared" });
    const cutoff =
      mockDbActivityLogDeleteMany.mock.calls[0][0].where.timestamp.lt;
    expect(Date.now() - cutoff).toBeGreaterThanOrEqual(7 * 24 * 60 * 60 * 1000);
    expect(mockLogActivity).toHaveBeenCalledWith(
      "AUDIT_LOG_CLEARED",
      expect.objectContaining({ userEmail: "admin@example.com" }),
    );
    expect(mockKvDel).toHaveBeenCalled();
  });

  it("returns 500 on error", async () => {
    mockDbActivityLogDeleteMany.mockRejectedValue(new Error("db error"));
    const response = await DELETE(
      new NextRequest("http://localhost:3000/api/admin/audit", {
        method: "DELETE",
      }),
    );
    expect(response.status).toBe(500);
  });
});
