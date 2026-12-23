import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockKv, mockKvGet, mockKvSmembers, mockKvZrange } = vi.hoisted(() => ({
  mockKvGet: vi.fn(),
  mockKv: { zadd: vi.fn(), incr: vi.fn(), expire: vi.fn(), sadd: vi.fn() },
  mockKvSmembers: vi.fn(),
  mockKvZrange: vi.fn(),
}));

vi.mock("@/lib/kv", () => ({
  kv: {
    ...mockKv,
    mget: (...keys: string[]) => Promise.all(keys.map((key) => mockKvGet(key))),
    set: vi.fn(),
    scard: vi.fn().mockResolvedValue(1),
    smembers: mockKvSmembers,
    zrange: mockKvZrange,
  },
}));

const { mockPublish } = vi.hoisted(() => ({ mockPublish: vi.fn() }));

vi.mock("@/lib/events/pipeline", () => ({
  mapBandwidthToSeverity: vi.fn(() => "info"),
  publishPipelineEvent: mockPublish,
  trimHistory: vi.fn(),
}));

import {
  getAnalyticsData,
  MAX_ANALYTICS_EVENTS,
  trackPageView,
} from "@/lib/analyticsTracker";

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
      if (key.includes(":daily-views:")) return Promise.resolve(5);
      if (key.includes(":daily-visitors:")) return Promise.resolve(3);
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

  it("adds up the daily counters", async () => {
    mockKvGet.mockImplementation(async (key: string) => {
      if (key.endsWith(todayKey)) return 5;
      return key.endsWith(yesterdayKey) || key.endsWith(day10Key) ? 2 : null;
    });
    const data = await getAnalyticsData();

    expect(data.overview).toMatchObject({
      viewsToday: 5,
      viewsYesterday: 2,
      viewsThisWeek: 7,
      viewsThisMonth: 9,
      visitorsToday: 5,
    });
    expect(data.bandwidth).toMatchObject({
      totalToday: 5,
      totalThisWeek: 7,
      totalThisMonth: 9,
    });
    expect(data.dailyTrend).toHaveLength(30);
    expect(data.dailyTrend.at(-1)).toMatchObject({ views: 5, visitors: 5 });
    expect(data.bandwidth.dailyTrend.at(-2)?.bytes).toBe(2);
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

describe("analyticsTracker trackPageView", () => {
  const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  const view = (userAgent: string, ip = "203.0.113.7") =>
    trackPageView({ path: "/", ip, userAgent, referrer: "" });
  const stored = (): string => JSON.stringify(mockKv.zadd.mock.calls);

  beforeEach(() => vi.clearAllMocks());

  it("recognises iPhones and iPads", async () => {
    await view(IPHONE);
    expect(mockPublish.mock.calls[0][0].metadata).toMatchObject({
      os: "iOS",
      device: "Mobile",
    });
    await view(IPHONE.replaceAll("iPhone", "iPad"));
    expect(mockPublish.mock.calls[1][0].metadata).toMatchObject({
      os: "iOS",
      device: "Tablet",
    });
  });

  it("skips bots but not a phone brand that ends in bot", async () => {
    await view(
      "Mozilla/5.0 (Linux; Android 6.0.1) Chrome/141.0 Mobile Safari/537.36 (compatible; Googlebot/2.1)",
    );
    expect(mockKv.zadd).not.toHaveBeenCalled();
    await view("Mozilla/5.0 (Linux; Android 14; CUBOT X70) Chrome/141.0");
    expect(mockKv.zadd).toHaveBeenCalled();
  });

  it("stores neither the IP address nor the user agent", async () => {
    await view(IPHONE);
    expect(stored() + JSON.stringify(mockPublish.mock.calls)).not.toMatch(
      /203\.0\.113\.7|AppleWebKit/,
    );

    const visitors = () => mockKv.sadd.mock.calls.map(([, id]) => id);
    await view(IPHONE);
    await view(IPHONE, "203.0.113.8");
    expect(visitors()[1]).toBe(visitors()[0]);
    expect(visitors()[2]).not.toBe(visitors()[0]);
  });
});
