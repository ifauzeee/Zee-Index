import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockKvGet, mockKvSmembers, mockKvZrange } = vi.hoisted(() => ({
  mockKvGet: vi.fn(),
  mockKvSmembers: vi.fn(),
  mockKvZrange: vi.fn(),
}));

vi.mock("@/lib/kv", () => ({
  kv: {
    get: mockKvGet,
    smembers: mockKvSmembers,
    zrange: mockKvZrange,
  },
}));

vi.mock("@/lib/events/pipeline", () => ({
  mapBandwidthToSeverity: vi.fn(() => "info"),
  publishPipelineEvent: vi.fn(),
}));

import { getAnalyticsData, MAX_ANALYTICS_EVENTS } from "@/lib/analyticsTracker";

function getDayKey(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const now = Date.now();
const todayKey = getDayKey(now);
const yesterdayKey = getDayKey(now - 86400000);
const day10Key = getDayKey(now - 10 * 86400000);
const staleDayKey = getDayKey(now - 40 * 86400000);

function isKey(key: string, suffix: string): boolean {
  return key.endsWith(`:${suffix}`);
}

describe("analyticsTracker getAnalyticsData", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockKvGet.mockImplementation((key: string) => {
      if (isKey(key, "daily-views")) return Promise.resolve(5);
      if (isKey(key, "daily-visitors")) return Promise.resolve(3);
      if (key.includes(":bandwidth:")) return Promise.resolve(1024);
      return Promise.resolve(null);
    });

    mockKvSmembers.mockImplementation((key: string) => {
      if (key.endsWith(todayKey)) return Promise.resolve(["repeat", "new"]);
      if (key.endsWith(yesterdayKey))
        return Promise.resolve(["repeat", "yesterday"]);
      if (key.endsWith(day10Key)) return Promise.resolve(["repeat", "day10"]);
      return Promise.resolve(["repeat"]);
    });

    mockKvZrange.mockImplementation((key: string) => {
      if (isKey(key, "pageviews")) {
        const base = {
          id: "event",
          path: "/today",
          visitorId: "new",
          ip: "203.0.113.1",
          userAgent: "TestAgent/1.0",
          referrer: "",
          browser: "Chrome",
          os: "Linux",
          device: "Desktop",
        };
        return Promise.resolve([
          { ...base, timestamp: now },
          {
            ...base,
            id: "stale-event",
            path: "/stale",
            visitorId: "old",
            timestamp: now - 40 * 86400000,
          },
        ]);
      }
      if (isKey(key, "popular-pages")) {
        return Promise.resolve([
          { path: "/today", dayKey: todayKey },
          { path: "/stale", dayKey: staleDayKey },
        ]);
      }
      if (isKey(key, "device-stats")) {
        return Promise.resolve([
          {
            browser: "Chrome",
            os: "Linux",
            device: "Desktop",
            dayKey: todayKey,
          },
          { browser: "Old", os: "Old", device: "Desktop", dayKey: staleDayKey },
        ]);
      }
      if (isKey(key, "referrers")) {
        return Promise.resolve([
          { source: "today.example", dayKey: todayKey },
          { source: "stale.example", dayKey: staleDayKey },
        ]);
      }
      return Promise.resolve([]);
    });
  });

  it("counts monthly visitors once even when they return on other days", async () => {
    const data = await getAnalyticsData();

    // The daily sets repeat the same visitor every day. Summing daily unique
    // counts would report one visitor per day; the union reports the person.
    expect(data.overview.visitorsThisWeek).toBe(3);
    expect(data.overview.visitorsThisMonth).toBe(4);
    expect(mockKvSmembers).toHaveBeenCalledTimes(30);
  });

  it("reads sorted sets through a bounded rank window", async () => {
    await getAnalyticsData();

    const boundedKeys = [
      "pageviews",
      "popular-pages",
      "device-stats",
      "referrers",
    ];

    for (const suffix of boundedKeys) {
      const call = mockKvZrange.mock.calls.find(([key]) =>
        isKey(key as string, suffix),
      );
      expect(call).toBeDefined();
      expect(call?.[1]).toBe(-MAX_ANALYTICS_EVENTS);
      expect(call?.[2]).toBe(-1);
      expect(call?.[3]).toBeUndefined();
    }
  });

  it("drops events outside the 30-day window", async () => {
    const data = await getAnalyticsData();

    expect(data.popularPages).toEqual([{ path: "/today", views: 1 }]);
    expect(data.deviceBreakdown.browsers).toEqual([
      { name: "Chrome", count: 1 },
    ]);
    expect(data.topReferrers).toEqual([{ source: "today.example", count: 1 }]);

    const activeToday = data.hourlyViews.reduce(
      (sum, hour) => sum + hour.views,
      0,
    );
    expect(activeToday).toBe(1);
  });
});
