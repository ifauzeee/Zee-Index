import { kv } from "@/lib/kv";
import { createHmac, randomUUID } from "crypto";
import { logger } from "@/lib/logger";
import {
  deviceStatsPayloadSchema,
  pageViewEventSchema,
  parseSchemaValue,
  popularPagePayloadSchema,
  referrerPayloadSchema,
  type DeviceStatsPayload,
  type PopularPagePayload,
  type ReferrerPayload,
} from "@/lib/telemetry";
import {
  mapBandwidthToSeverity,
  publishPipelineEvent,
  trimHistory,
} from "@/lib/events/pipeline";

const PAGEVIEW_KEY = "zee-index:analytics:pageviews";
const VISITOR_KEY = "zee-index:analytics:visitors";
const DAILY_VIEWS_KEY = "zee-index:analytics:daily-views";
const DAILY_VISITORS_KEY = "zee-index:analytics:daily-visitors";
const POPULAR_PAGES_KEY = "zee-index:analytics:popular-pages";
const DEVICE_STATS_KEY = "zee-index:analytics:device-stats";
const REFERRER_KEY = "zee-index:analytics:referrers";
const BANDWIDTH_KEY = "zee-index:analytics:bandwidth";
const ACTIVE_VISITORS_KEY = "zee-index:analytics:active-visitors";

const LOG_EXPIRATION_SECONDS = 60 * 60 * 24 * 90;

export const MAX_ANALYTICS_EVENTS = 10_000;

const ANALYTICS_WINDOW_DAYS = 30;

async function countDistinctVisitors(
  now: number,
): Promise<{ week: number; month: number }> {
  const keys = Array.from(
    { length: ANALYTICS_WINDOW_DAYS },
    (_, i) => `${VISITOR_KEY}:${getDayKey(now - i * 86400000)}`,
  );

  const dailySets = await Promise.all(keys.map((key) => kv.smembers(key)));
  const weekVisitors = new Set<string>();
  const monthVisitors = new Set<string>();

  dailySets.forEach((dailySet, index) => {
    for (const visitorId of dailySet) {
      monthVisitors.add(visitorId);
      if (index < 7) weekVisitors.add(visitorId);
    }
  });

  return { week: weekVisitors.size, month: monthVisitors.size };
}

export interface AnalyticsData {
  overview: {
    viewsToday: number;
    viewsYesterday: number;
    viewsThisWeek: number;
    viewsThisMonth: number;
    visitorsToday: number;
    visitorsYesterday: number;
    visitorsThisWeek: number;
    visitorsThisMonth: number;
    activeNow: number;
  };
  hourlyViews: { hour: string; views: number; visitors: number }[];
  dailyTrend: { date: string; views: number; visitors: number }[];
  popularPages: { path: string; views: number }[];
  deviceBreakdown: {
    browsers: { name: string; count: number }[];
    os: { name: string; count: number }[];
    devices: { name: string; count: number }[];
  };
  topReferrers: { source: string; count: number }[];
  bandwidth: {
    totalToday: number;
    totalThisWeek: number;
    totalThisMonth: number;
    dailyTrend: { date: string; bytes: number }[];
  };
}

function generateId(): string {
  return `${Date.now()}-${randomUUID().replace(/-/g, "").substring(0, 12)}`;
}

function getDayKey(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// "CUBOT" is a phone brand.
const BOT_PATTERN =
  /(?<!cu)bot\b|crawler|spider|slurp|facebookexternalhit|headless/i;

/**
 * Counts one visitor once without storing who it was. Keyed, because a plain
 * hash of an IP address can be reversed by trying every address.
 */
function getVisitorId(ip: string, userAgent: string): string {
  const digest = createHmac("sha256", process.env.NEXTAUTH_SECRET || "")
    .update(`analytics:${ip}:${userAgent}`)
    .digest("hex");
  return `v-${digest.slice(0, 16)}`;
}

function parseUserAgent(ua: string): {
  browser: string;
  os: string;
  device: string;
} {
  let browser = "Other";
  let os = "Other";
  let device = "Desktop";

  if (ua.includes("Firefox/")) browser = "Firefox";
  else if (ua.includes("Edg/")) browser = "Edge";
  else if (ua.includes("OPR/") || ua.includes("Opera/")) browser = "Opera";
  else if (ua.includes("Chrome/") && !ua.includes("Edg/")) browser = "Chrome";
  else if (ua.includes("Safari/") && !ua.includes("Chrome/"))
    browser = "Safari";

  if (ua.includes("Windows")) os = "Windows";
  // iPhones and iPads also say "like Mac OS X".
  else if (ua.includes("iPhone") || ua.includes("iPad")) os = "iOS";
  else if (ua.includes("Mac OS X") || ua.includes("Macintosh")) os = "macOS";
  else if (ua.includes("Linux") && !ua.includes("Android")) os = "Linux";
  else if (ua.includes("Android")) os = "Android";
  else if (ua.includes("CrOS")) os = "ChromeOS";

  if (ua.includes("iPad") || ua.includes("Tablet")) device = "Tablet";
  else if (ua.includes("Mobile") || ua.includes("Android")) device = "Mobile";

  return { browser, os, device };
}

export async function trackPageView(params: {
  path: string;
  ip: string;
  userAgent: string;
  referrer: string;
}): Promise<void> {
  if (BOT_PATTERN.test(params.userAgent)) return;

  try {
    const timestamp = Date.now();
    const dayKey = getDayKey(timestamp);
    const { browser, os, device } = parseUserAgent(params.userAgent);

    const visitorId = getVisitorId(params.ip, params.userAgent);

    const event = pageViewEventSchema.parse({
      id: generateId(),
      path: params.path,
      timestamp,
      visitorId,
      referrer: params.referrer,
      browser,
      os,
      device,
    });

    await kv.zadd(PAGEVIEW_KEY, {
      score: timestamp,
      member: JSON.stringify(event),
    });

    await kv.incr(`${DAILY_VIEWS_KEY}:${dayKey}`);
    await kv.expire(`${DAILY_VIEWS_KEY}:${dayKey}`, LOG_EXPIRATION_SECONDS);

    await kv.sadd(`${VISITOR_KEY}:${dayKey}`, visitorId);
    await kv.expire(`${VISITOR_KEY}:${dayKey}`, LOG_EXPIRATION_SECONDS);

    const isNewVisitorToday = await kv.scard(`${VISITOR_KEY}:${dayKey}`);
    await kv.set(`${DAILY_VISITORS_KEY}:${dayKey}`, isNewVisitorToday, {
      ex: LOG_EXPIRATION_SECONDS,
    });

    await kv.zadd(ACTIVE_VISITORS_KEY, {
      score: timestamp,
      member: visitorId,
    });

    await kv.zadd(POPULAR_PAGES_KEY, {
      score: timestamp,
      member: JSON.stringify({
        path: params.path,
        dayKey,
      } satisfies PopularPagePayload),
    });

    await kv.zadd(DEVICE_STATS_KEY, {
      score: timestamp,
      member: JSON.stringify({
        browser,
        os,
        device,
        dayKey,
      } satisfies DeviceStatsPayload),
    });

    if (params.referrer && params.referrer !== "") {
      try {
        const refUrl = new URL(params.referrer);
        const source = refUrl.hostname || "Direct";
        await kv.zadd(REFERRER_KEY, {
          score: timestamp,
          member: JSON.stringify({ source, dayKey } satisfies ReferrerPayload),
        });
      } catch {}
    }

    await Promise.all(
      [
        PAGEVIEW_KEY,
        ACTIVE_VISITORS_KEY,
        POPULAR_PAGES_KEY,
        DEVICE_STATS_KEY,
        REFERRER_KEY,
      ].map((key) => trimHistory(key, timestamp)),
    );

    await publishPipelineEvent({
      id: event.id,
      timestamp: event.timestamp,
      type: "analytics:pageview",
      message: `Page viewed: ${event.path}`,
      severity: "info",
      payload: {
        path: event.path,
        referrer: event.referrer,
        visitorId: event.visitorId,
      },
      metadata: {
        browser: event.browser,
        os: event.os,
        device: event.device,
      },
      category: "analytics",
      source: "analytics",
      publishRealtime: false,
    });
  } catch (error) {
    logger.error({ err: error }, "[Analytics] Failed to track page view");
  }
}

export async function trackBandwidth(bytes: number): Promise<void> {
  try {
    const dayKey = getDayKey(Date.now());
    const currentKey = `${BANDWIDTH_KEY}:${dayKey}`;
    await kv.incrby(currentKey, bytes);
    await kv.expire(currentKey, LOG_EXPIRATION_SECONDS);

    await publishPipelineEvent({
      type: "analytics:bandwidth",
      message: `Bandwidth tracked: ${bytes} bytes`,
      severity: mapBandwidthToSeverity(bytes),
      payload: {
        bytes,
        dayKey,
      },
      category: "analytics",
      source: "analytics",
      publishRealtime: false,
    });
  } catch (error) {
    logger.error({ err: error }, "[Analytics] Failed to track bandwidth");
  }
}

export async function getAnalyticsData(): Promise<AnalyticsData> {
  const now = Date.now();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  // Newest first: index 0 is today.
  const days = Array.from({ length: ANALYTICS_WINDOW_DAYS }, (_, i) => {
    const date = new Date(now - i * 86400000);
    return {
      key: getDayKey(date.getTime()),
      label: `${date.getDate()}/${date.getMonth() + 1}`,
    };
  });
  const readDays = async (prefix: string): Promise<number[]> => {
    const values = await kv.mget<number>(
      ...days.map(({ key }) => `${prefix}:${key}`),
    );
    return values.map((value) => Number(value) || 0);
  };
  const readLatest = (key: string) =>
    kv.zrange<unknown>(key, -MAX_ANALYTICS_EVENTS, -1);
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

  const [
    dailyViews,
    dailyVisitors,
    dailyBytes,
    { week: visitorsThisWeek, month: visitorsThisMonth },
    activeMembers,
    todayEvents,
    popularRaw,
    deviceRaw,
    referrerRaw,
  ] = await Promise.all([
    readDays(DAILY_VIEWS_KEY),
    readDays(DAILY_VISITORS_KEY),
    readDays(BANDWIDTH_KEY),
    // Daily unique counts cannot be added up: a visitor returning on another
    // day would be counted again. Union the daily sets for a distinct count.
    countDistinctVisitors(now),
    kv.zrange<string>(ACTIVE_VISITORS_KEY, now - 5 * 60 * 1000, now, {
      byScore: true,
    }),
    readLatest(PAGEVIEW_KEY),
    readLatest(POPULAR_PAGES_KEY),
    readLatest(DEVICE_STATS_KEY),
    readLatest(REFERRER_KEY),
  ]);

  const oldestDayKey = days[days.length - 1].key;
  const isRecentDayKey = (dayKey: string | undefined): boolean =>
    Boolean(dayKey && dayKey >= oldestDayKey && dayKey <= days[0].key);

  const activeNow = new Set(activeMembers).size;

  const hourlyViews: { hour: string; views: number; visitors: number }[] =
    Array(24)
      .fill(0)
      .map((_, i) => ({
        hour: `${String(i).padStart(2, "0")}:00`,
        views: 0,
        visitors: 0,
      }));

  const hourlyVisitorSets = new Map<number, Set<string>>();
  for (const rawEvent of todayEvents) {
    try {
      const event =
        typeof rawEvent === "string"
          ? parseSchemaValue(rawEvent, pageViewEventSchema)
          : pageViewEventSchema.safeParse(rawEvent).data;
      if (!event || event.timestamp < todayStart.getTime()) {
        continue;
      }
      const hour = new Date(event.timestamp).getHours();
      hourlyViews[hour].views++;

      if (!hourlyVisitorSets.has(hour)) hourlyVisitorSets.set(hour, new Set());
      hourlyVisitorSets.get(hour)!.add(event.visitorId);
    } catch {
      // individual event parse failure — safely skips malformed data
    }
  }
  for (const [hour, visitors] of hourlyVisitorSets) {
    hourlyViews[hour].visitors = visitors.size;
  }

  const pageCounts = new Map<string, number>();
  for (const raw of popularRaw) {
    const parsed =
      typeof raw === "string"
        ? parseSchemaValue(raw, popularPagePayloadSchema)
        : popularPagePayloadSchema.safeParse(raw).data;
    if (!parsed || !isRecentDayKey(parsed.dayKey)) {
      continue;
    }
    pageCounts.set(parsed.path, (pageCounts.get(parsed.path) || 0) + 1);
  }
  const popularPages = Array.from(pageCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([path, views]) => ({ path, views }));

  const browserCounts = new Map<string, number>();
  const osCounts = new Map<string, number>();
  const deviceCounts = new Map<string, number>();

  for (const raw of deviceRaw) {
    const parsed =
      typeof raw === "string"
        ? parseSchemaValue(raw, deviceStatsPayloadSchema)
        : deviceStatsPayloadSchema.safeParse(raw).data;
    if (!parsed || !isRecentDayKey(parsed.dayKey)) {
      continue;
    }

    browserCounts.set(
      parsed.browser,
      (browserCounts.get(parsed.browser) || 0) + 1,
    );
    osCounts.set(parsed.os, (osCounts.get(parsed.os) || 0) + 1);
    deviceCounts.set(parsed.device, (deviceCounts.get(parsed.device) || 0) + 1);
  }

  const toSorted = (map: Map<string, number>) =>
    Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, count]) => ({ name, count }));

  const referrerCounts = new Map<string, number>();
  for (const raw of referrerRaw) {
    const parsed =
      typeof raw === "string"
        ? parseSchemaValue(raw, referrerPayloadSchema)
        : referrerPayloadSchema.safeParse(raw).data;
    if (!parsed || !isRecentDayKey(parsed.dayKey)) {
      continue;
    }

    referrerCounts.set(
      parsed.source,
      (referrerCounts.get(parsed.source) || 0) + 1,
    );
  }
  const topReferrers = Array.from(referrerCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([source, count]) => ({ source, count }));

  return {
    overview: {
      viewsToday: dailyViews[0],
      viewsYesterday: dailyViews[1],
      viewsThisWeek: sum(dailyViews.slice(0, 7)),
      viewsThisMonth: sum(dailyViews),
      visitorsToday: dailyVisitors[0],
      visitorsYesterday: dailyVisitors[1],
      visitorsThisWeek,
      visitorsThisMonth,
      activeNow,
    },
    hourlyViews,
    dailyTrend: days
      .map(({ label }, i) => ({
        date: label,
        views: dailyViews[i],
        visitors: dailyVisitors[i],
      }))
      .reverse(),
    popularPages,
    deviceBreakdown: {
      browsers: toSorted(browserCounts),
      os: toSorted(osCounts),
      devices: toSorted(deviceCounts),
    },
    topReferrers,
    bandwidth: {
      totalToday: dailyBytes[0],
      totalThisWeek: sum(dailyBytes.slice(0, 7)),
      totalThisMonth: sum(dailyBytes),
      dailyTrend: days
        .map(({ label }, i) => ({ date: label, bytes: dailyBytes[i] }))
        .reverse(),
    },
  };
}
