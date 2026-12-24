import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockKv, mockSendMail, mockNotify } = vi.hoisted(() => ({
  mockKv: {
    get: vi.fn(),
    set: vi.fn(),
    zrange: vi.fn(),
    hget: vi.fn(),
    hset: vi.fn(),
    hdel: vi.fn(),
    zadd: vi.fn(),
    zcard: vi.fn(),
    zrem: vi.fn(),
    hgetall: vi.fn(),
    smembers: vi.fn(),
  },
  mockSendMail: vi.fn(),
  mockNotify: vi.fn(),
}));

vi.mock("@/lib/kv", () => ({
  kv: mockKv,
}));

vi.mock("@/lib/mailer", () => ({
  sendMail: mockSendMail,
}));

vi.mock("@/lib/notification", () => ({
  notifyIncidentChannels: mockNotify,
}));

import {
  evaluateIncidentRules,
  listIncidents,
  updateIncidentStatus,
} from "@/lib/incident-monitor";

function record(id: string, overrides: object) {
  const createdAt = 1_600_000_000_000;
  return {
    id,
    ruleId: "rule",
    fingerprint: id,
    title: "Title",
    description: "Description",
    severity: "warning",
    createdAt,
    updatedAt: createdAt,
    lastTriggeredAt: createdAt,
    triggerCount: 1,
    cooldownSeconds: 600,
    ...overrides,
  };
}

describe("lib/incident-monitor", () => {
  beforeEach(() => {
    process.env.ADMIN_EMAILS = "";
    vi.clearAllMocks();
    vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);

    mockKv.get.mockResolvedValue(null);
    mockKv.set.mockResolvedValue("OK");
    mockKv.zrange.mockResolvedValue([]);
    mockKv.hget.mockResolvedValue(null);
    mockKv.hset.mockResolvedValue(1);
    mockKv.hdel.mockResolvedValue(1);
    mockKv.zadd.mockResolvedValue(1);
    mockKv.zcard.mockResolvedValue(0);
    mockKv.hgetall.mockResolvedValue({});
    mockKv.smembers.mockResolvedValue(["admin@example.com"]);
    mockSendMail.mockResolvedValue(undefined);
  });

  it("creates incidents from security/auth/download alert rules", async () => {
    const securityEvent = {
      id: "evt-security-1",
      type: "security:alert",
      message: "Unauthorized access attempt detected",
      severity: "error",
      timestamp: 1_700_000_000_000 - 10_000,
      category: "security",
      source: "activity-log",
      payload: { reason: "unauthorized_access" },
    };

    const authFailures = Array.from({ length: 5 }).map((_, idx) => ({
      id: `evt-auth-${idx}`,
      type: "auth:failure",
      message: "Failed to authenticate",
      severity: "error",
      timestamp: 1_700_000_000_000 - 30_000 + idx * 1000,
      category: "auth",
      source: "activity-log",
      userEmail: "attacker@example.com",
      payload: { reason: "invalid_password" },
    }));

    const downloadEvents = Array.from({ length: 45 }).map((_, idx) => ({
      id: `evt-download-${idx}`,
      type: "file:download",
      message: "downloaded file",
      severity: "info",
      timestamp: 1_700_000_000_000 - 20_000 + idx * 100,
      category: "file",
      source: "activity-log",
    }));

    mockKv.zrange
      .mockResolvedValueOnce([
        securityEvent,
        authFailures[0],
        downloadEvents[0],
      ])
      .mockResolvedValueOnce(authFailures)
      .mockResolvedValueOnce(downloadEvents);

    const summary = await evaluateIncidentRules();

    expect(summary.processedEvents).toBe(3);
    expect(summary.createdIncidents).toBe(3);
    expect(summary.updatedIncidents).toBe(0);
    expect(mockKv.hset).toHaveBeenCalled();
    expect(mockKv.zadd).toHaveBeenCalled();
    expect(mockSendMail).toHaveBeenCalled();
  });

  describe("an incident that is already known", () => {
    const now = 1_700_000_000_000;
    const trigger = async (known: object) => {
      mockKv.hget.mockImplementation(async (key: string) =>
        key.endsWith(":open-index")
          ? "incident-1"
          : {
              id: "incident-1",
              ruleId: "security_alert_immediate",
              fingerprint: "security:rate_limited",
              title: "Security alert detected",
              description: "desc",
              severity: "critical",
              status: "open",
              createdAt: now - 3_600_000,
              updatedAt: now - 3_600_000,
              lastTriggeredAt: now - 3_600_000,
              triggerCount: 1,
              cooldownSeconds: 600,
              ...known,
            },
      );
      mockKv.zrange.mockResolvedValueOnce([
        {
          id: "evt-1",
          type: "security:alert",
          message: "Rate limit threshold reached",
          severity: "warning",
          timestamp: now - 1000,
          payload: { reason: "rate_limited" },
        },
      ]);
      const summary = await evaluateIncidentRules();
      expect(summary.updatedIncidents).toBe(1);
    };

    it("notifies again, once per cooldown", async () => {
      await trigger({});
      expect(mockNotify).toHaveBeenCalledOnce();
      expect(mockSendMail).toHaveBeenCalledOnce();

      mockKv.get.mockImplementation(async (key: string) =>
        key.includes("notify-cooldown") ? now : null,
      );
      await trigger({});
      expect(mockNotify).toHaveBeenCalledOnce();
    });

    it("stays quiet once acknowledged, until it returns after a day", async () => {
      await trigger({ status: "acknowledged" });
      expect(mockNotify).not.toHaveBeenCalled();
      await trigger({
        status: "acknowledged",
        lastTriggeredAt: now - 2 * 86_400_000,
      });
      expect(mockNotify).toHaveBeenCalledOnce();
    });

    it("uses the chat channels without any admin e-mail", async () => {
      mockKv.smembers.mockResolvedValue([]);
      await trigger({});
      expect(mockSendMail).not.toHaveBeenCalled();
      expect(mockNotify).toHaveBeenCalledOnce();
    });
  });

  it("updates incident status and clears open index when resolved", async () => {
    mockKv.hget.mockImplementation(async (key: string, field: string) => {
      if (key.endsWith(":data") && field === "incident-1") {
        return {
          id: "incident-1",
          ruleId: "auth_failure_burst",
          fingerprint: "auth-failure:user@example.com",
          title: "Auth failure burst",
          description: "desc",
          severity: "error",
          status: "open",
          createdAt: 1_700_000_000_000 - 1000,
          updatedAt: 1_700_000_000_000 - 1000,
          lastTriggeredAt: 1_700_000_000_000 - 1000,
          triggerCount: 1,
          sourceEventIds: ["evt-1"],
          cooldownSeconds: 900,
        };
      }
      return null;
    });

    const updated = await updateIncidentStatus({
      id: "incident-1",
      status: "resolved",
      actor: "admin@example.com",
    });

    expect(updated).toBeTruthy();
    expect(updated?.status).toBe("resolved");
    expect(mockKv.hdel).toHaveBeenCalled();
    expect(mockKv.hset).toHaveBeenCalled();
  });

  it("lists incidents with timeline ordering", async () => {
    mockKv.zrange.mockResolvedValue(["incident-1"]);
    mockKv.hget.mockResolvedValue({
      id: "incident-1",
      ruleId: "security_alert_immediate",
      fingerprint: "security:unauthorized_access",
      title: "Security alert detected",
      description: "desc",
      severity: "critical",
      status: "open",
      createdAt: 1_700_000_000_000 - 1000,
      updatedAt: 1_700_000_000_000 - 1000,
      lastTriggeredAt: 1_700_000_000_000 - 1000,
      triggerCount: 1,
      sourceEventIds: ["evt-1"],
      cooldownSeconds: 600,
    });
    mockKv.zcard.mockResolvedValue(1);
    mockKv.hgetall.mockResolvedValue({
      "security_alert_immediate:security:unauthorized_access": "incident-1",
    });

    const result = await listIncidents({ limit: 10, status: "all" });

    expect(result.total).toBe(1);
    expect(result.openCount).toBe(1);
    expect(result.incidents).toHaveLength(1);
    expect(result.incidents[0].id).toBe("incident-1");
  });

  it("filters by status before cutting out a page", async () => {
    const statuses = ["open", "resolved", "open", "resolved"] as const;
    mockKv.zrange.mockResolvedValue(["0", "1", "2", "3"]);
    mockKv.hget.mockImplementation(async (_key: string, id: string) =>
      record(id, { status: statuses[Number(id)] }),
    );

    const page = await listIncidents({
      limit: 1,
      offset: 1,
      status: "resolved",
    });

    expect(page.incidents.map((incident) => incident.id)).toEqual(["3"]);
    expect(page.total).toBe(2);
  });

  it("removes incidents resolved more than 90 days ago", async () => {
    const day = 24 * 60 * 60 * 1000;
    const incidents: Record<string, object> = {
      old: record("old", {
        status: "resolved",
        resolvedAt: Date.now() - 91 * day,
      }),
      recent: record("recent", {
        status: "resolved",
        resolvedAt: Date.now() - 5 * day,
      }),
      open: record("open", { status: "open" }),
    };
    mockKv.zrange.mockImplementation(async (key: string) =>
      key.endsWith("incidents:timeline") ? Object.keys(incidents) : [],
    );
    mockKv.hget.mockImplementation(
      async (_key: string, id: string) => incidents[id] ?? null,
    );

    await evaluateIncidentRules();

    expect(mockKv.hdel.mock.calls.map((call) => call[1])).toEqual(["old"]);
    expect(mockKv.zrem.mock.calls.map((call) => call[1])).toEqual(["old"]);
  });

  it("falls back to the default for an unusable threshold", async () => {
    vi.stubEnv("ALERT_DOWNLOAD_SPIKE_THRESHOLD", "lots");
    vi.resetModules();
    const monitor = await import("@/lib/incident-monitor");
    vi.unstubAllEnvs();
    const downloads = Array.from({ length: 40 }, (_, index) => ({
      id: `d${index}`,
      type: "file:download",
      message: "download",
      severity: "info",
      timestamp: Date.now() - 1000,
    }));
    mockKv.zrange.mockImplementation(async (key: string) =>
      key.endsWith("incidents:timeline") ? [] : downloads,
    );

    expect((await monitor.evaluateIncidentRules()).createdIncidents).toBe(1);
  });
});
