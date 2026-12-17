import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    activityLog: {
      create: vi
        .fn()
        .mockImplementation((args) =>
          Promise.resolve({ id: "mock-id", ...args.data }),
        ),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      groupBy: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue({
    get: vi.fn().mockImplementation((key: string) => {
      if (key === "x-forwarded-for") return "192.168.1.1";
      if (key === "user-agent") return "TestAgent/1.0";
      return null;
    }),
  }),
}));

import {
  logActivity,
  getActivityLogs,
  getActivityStats,
  type ActivityType,
} from "@/lib/activityLogger";
import { db } from "@/lib/db";

describe("activityLogger", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("logActivity", () => {
    it("logs a basic activity", async () => {
      const result = await logActivity("UPLOAD", {
        itemName: "test.pdf",
        userEmail: "user@example.com",
      });

      expect(result).toBeDefined();
      expect(result?.type).toBe("UPLOAD");
      expect(result?.itemName).toBe("test.pdf");
      expect(result?.severity).toBe("info");
      expect(db.activityLog.create).toHaveBeenCalled();
    });

    it("assigns correct severity levels", async () => {
      const testCases: { type: ActivityType; expectedSeverity: string }[] = [
        { type: "UPLOAD", expectedSeverity: "info" },
        { type: "DELETE", expectedSeverity: "warning" },
        { type: "LOGIN_FAILURE", expectedSeverity: "error" },
        { type: "ADMIN_ADDED", expectedSeverity: "critical" },
      ];

      for (const { type, expectedSeverity } of testCases) {
        const result = await logActivity(type, {});
        expect(result?.severity).toBe(expectedSeverity);
      }
    });

    it("logs security events to security log", async () => {
      await logActivity("UNAUTHORIZED_ACCESS", {
        userEmail: "attacker@evil.com",
      });

      expect(db.activityLog.create).toHaveBeenCalled();
    });

    it("logs admin actions to audit log", async () => {
      await logActivity("ADMIN_ADDED", {
        userEmail: "admin@example.com",
        targetUser: "newadmin@example.com",
      });

      expect(db.activityLog.create).toHaveBeenCalled();
    });

    it("includes client info in logs", async () => {
      const result = await logActivity("DOWNLOAD", {
        itemName: "file.zip",
      });

      expect(result?.ipAddress).toBeDefined();
      expect(result?.userAgent).toBeDefined();
    });

    it("round-trips typed metadata for supported activity types", async () => {
      const result = await logActivity("DOWNLOAD", {
        itemName: "file.zip",
        metadata: {
          fileId: "file-123",
          mimeType: "application/zip",
          rangeRequest: false,
          isShareAccess: true,
          shareLinkId: "share-123",
        },
      });

      expect(result?.metadata).toEqual({
        fileId: "file-123",
        mimeType: "application/zip",
        rangeRequest: false,
        isShareAccess: true,
        shareLinkId: "share-123",
      });
    });
  });

  describe("getActivityLogs", () => {
    it("returns empty array when no logs", async () => {
      const logs = await getActivityLogs();
      expect(logs).toEqual([]);
    });

    it("fetches from db correctly", async () => {
      const mockLogs = [
        {
          id: "1",
          type: "UPLOAD",
          timestamp: Date.now(),
          severity: "info",
          metadata: JSON.stringify({
            operation: "file_upload",
            fileId: "file-1",
            parentId: "folder-1",
          }),
        },
      ];

      vi.mocked(db.activityLog.findMany).mockResolvedValueOnce(mockLogs as any);

      const logs = await getActivityLogs();
      expect(logs.length).toBe(1);
      expect(logs[0].type).toBe("UPLOAD");
      expect(logs[0].metadata).toEqual({
        operation: "file_upload",
        fileId: "file-1",
        parentId: "folder-1",
      });
    });
  });

  describe("getActivityStats", () => {
    it("calculates stats from aggregates instead of the newest 1000 rows", async () => {
      vi.mocked(db.activityLog.count)
        .mockResolvedValueOnce(1500)
        .mockResolvedValueOnce(7)
        .mockResolvedValueOnce(42);
      vi.mocked(db.activityLog.groupBy)
        .mockResolvedValueOnce([
          { type: "UPLOAD", _count: { _all: 900 } },
          { type: "DOWNLOAD", _count: { _all: 600 } },
        ] as any)
        .mockResolvedValueOnce([
          { severity: "info", _count: { _all: 1200 } },
          { severity: "warning", _count: { _all: 300 } },
        ] as any);

      const stats = await getActivityStats();

      expect(stats.totalLogs).toBe(1500);
      expect(stats.byType).toEqual({ UPLOAD: 900, DOWNLOAD: 600 });
      expect(stats.bySeverity).toEqual({ info: 1200, warning: 300 });
      expect(stats.last24Hours).toBe(7);
      expect(stats.last7Days).toBe(42);
      expect(db.activityLog.findMany).not.toHaveBeenCalled();
    });
  });
});
