import { afterEach, expect, it, vi } from "vitest";
import { InMemoryKV } from "@/lib/kv/memory-kv";

const { store } = vi.hoisted(() => ({
  store: { kv: undefined as unknown },
}));

vi.mock("@/lib/kv", () => ({
  get kv() {
    return store.kv;
  },
}));

import { trackPageView } from "@/lib/analyticsTracker";
import { MAX_HISTORY_ENTRIES, trimHistory } from "@/lib/events/pipeline";

afterEach(() => vi.restoreAllMocks());

it("keeps only the newest entries once a history is full", async () => {
  const kv = new InMemoryKV();
  store.kv = kv;
  const now = Date.now();
  for (let i = 0; i < MAX_HISTORY_ENTRIES + 3; i++) {
    await kv.zadd("history", { score: now + i, member: `entry-${i}` });
  }

  await trimHistory("history", now + MAX_HISTORY_ENTRIES + 2);

  expect(await kv.zcard("history")).toBe(MAX_HISTORY_ENTRIES);
  expect(await kv.zrange("history", 0, 0)).toEqual(["entry-3"]);
});

it("does not drop entries below the limit", async () => {
  const kv = new InMemoryKV();
  store.kv = kv;
  const now = Date.now();
  await kv.zadd("history", { score: now, member: "a" });
  await kv.zadd("history", { score: now + 1, member: "b" });

  await trimHistory("history", now + 1);

  expect(await kv.zcard("history")).toBe(2);
});

it("gives every key written by a page view a TTL", async () => {
  const kv = new InMemoryKV();
  store.kv = kv;
  const expire = vi.spyOn(kv, "expire");
  const set = vi.spyOn(kv, "set");

  await trackPageView({
    path: "/docs",
    ip: "203.0.113.1",
    userAgent: "TestAgent/1.0",
    referrer: "https://example.com/",
  });

  const withTtl = new Set([
    ...expire.mock.calls.map(([key]) => key),
    ...set.mock.calls.filter(([, , o]) => o?.ex).map(([key]) => key),
  ]);
  const written = await kv.keys("*");
  expect(written).toContain("zee-index:event-stream");
  expect(written.filter((key) => !withTtl.has(key))).toEqual([]);
});
