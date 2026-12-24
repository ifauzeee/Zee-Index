import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kv } from "@/lib/kv";
import { createRateLimitResponse, KVRateLimiter } from "@/lib/ratelimit";
import type { RateLimitResult } from "@/lib/ratelimit";

vi.mock("@/lib/kv", () => ({
  kv: {
    incr: vi.fn(),
    expire: vi.fn(),
  },
}));

vi.mock("@/lib/logger", () => ({
  logger: {
    error: vi.fn(),
  },
}));

describe("lib/ratelimit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("createRateLimitResponse", () => {
    it("creates response headers with correct values", () => {
      const result: RateLimitResult = {
        success: true,
        limit: 100,
        remaining: 99,
        reset: 1700000000000,
      };

      const response = createRateLimitResponse(result);
      expect(response.headers["X-RateLimit-Limit"]).toBe("100");
      expect(response.headers["X-RateLimit-Remaining"]).toBe("99");
      expect(response.headers["X-RateLimit-Reset"]).toBe("1700000000000");
    });

    it("tells the client how many seconds to wait", () => {
      const result = { success: false, limit: 5, remaining: 0 };
      const after = (reset: number) =>
        createRateLimitResponse({ ...result, reset }).headers["Retry-After"];

      expect(Number(after(Date.now() + 30_000))).toBeGreaterThanOrEqual(29);
      expect(Number(after(Date.now() + 30_000))).toBeLessThanOrEqual(30);
      expect(after(Date.now() - 1000)).toBe("1");
    });

    it("handles zero remaining correctly", () => {
      const result: RateLimitResult = {
        success: false,
        limit: 50,
        remaining: 0,
        reset: 1700000000000,
      };

      const response = createRateLimitResponse(result);
      expect(response.headers["X-RateLimit-Remaining"]).toBe("0");
    });

    it("converts numbers to strings", () => {
      const result: RateLimitResult = {
        success: true,
        limit: 500,
        remaining: 499,
        reset: Date.now() + 60000,
      };

      const response = createRateLimitResponse(result);
      expect(typeof response.headers["X-RateLimit-Limit"]).toBe("string");
      expect(typeof response.headers["X-RateLimit-Remaining"]).toBe("string");
      expect(typeof response.headers["X-RateLimit-Reset"]).toBe("string");
    });
  });

  describe("RateLimitResult interface", () => {
    it("has all required fields", () => {
      const result: RateLimitResult = {
        success: true,
        limit: 100,
        remaining: 99,
        reset: Date.now(),
      };

      expect(result).toHaveProperty("success");
      expect(result).toHaveProperty("limit");
      expect(result).toHaveProperty("remaining");
      expect(result).toHaveProperty("reset");
    });
  });

  describe("KVRateLimiter circuit breaker", () => {
    it("fails closed after repeated KV failures and recovers after a successful probe", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-05-22T00:00:00.000Z"));

      const mockedKv = vi.mocked(kv);
      mockedKv.incr.mockRejectedValue(new Error("Redis unavailable"));

      const limiter = new KVRateLimiter("AUTH");

      for (let attempt = 0; attempt < 20; attempt++) {
        const result = await limiter.check("login:user@example.com");
        expect(result).toMatchObject({
          success: attempt < 20,
          remaining: Math.max(0, 19 - attempt),
        });
      }
      await expect(
        limiter.check("login:user@example.com"),
      ).resolves.toMatchObject({
        success: false,
        remaining: 0,
      });

      mockedKv.incr.mockClear();

      await expect(
        limiter.check("login:other@example.com"),
      ).resolves.toMatchObject({
        success: true,
        remaining: 19,
      });
      expect(mockedKv.incr).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(5 * 60 * 1000);
      mockedKv.incr.mockResolvedValueOnce(1);
      mockedKv.expire.mockResolvedValueOnce(1);

      await expect(
        limiter.check("login:other@example.com"),
      ).resolves.toMatchObject({
        success: true,
        remaining: 19,
      });
    });
  });

  describe("AUTH fallback on KV outage", () => {
    it("enforces the fixed-window limit locally and resets in the next window", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-11-02T00:00:00.000Z"));
      const mockedKv = vi.mocked(kv);
      mockedKv.incr.mockRejectedValue(new Error("Redis unavailable"));
      const limiter = new KVRateLimiter("AUTH");

      let result: RateLimitResult | undefined;
      for (let attempt = 0; attempt < 21; attempt++) {
        result = await limiter.check("login:reset@example.com");
      }

      expect(result).toMatchObject({ success: false, remaining: 0 });
      vi.setSystemTime(new Date("2026-11-02T00:05:00.000Z"));
      mockedKv.incr.mockRejectedValue(new Error("Redis unavailable"));
      await expect(
        limiter.check("login:reset@example.com"),
      ).resolves.toMatchObject({
        success: true,
        remaining: 19,
      });
    });

    it("keeps non-AUTH KV failures fail-open", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-11-02T00:00:00.000Z"));
      vi.mocked(kv).incr.mockRejectedValue(new Error("Redis unavailable"));

      await expect(
        new KVRateLimiter("API").check("api-client"),
      ).resolves.toMatchObject({
        success: true,
        remaining: 499,
      });
    });
  });

  describe("fixed windows (Z2-19)", () => {
    it("counts in a key that belongs to the current window", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-10-13T00:00:30Z"));
      const mockedKv = vi.mocked(kv);
      mockedKv.incr.mockResolvedValue(1);
      mockedKv.expire.mockResolvedValue(1);
      const limiter = new KVRateLimiter("AUTH");

      await limiter.check("203.0.113.9");
      vi.setSystemTime(new Date("2026-10-13T00:05:30Z"));
      await limiter.check("203.0.113.9");

      const [firstKey, secondKey] = mockedKv.incr.mock.calls.map((c) => c[0]);
      expect(firstKey).toMatch(/:AUTH:203\.0\.113\.9:\d+$/);
      // A counter whose TTL was never set cannot outlive its window.
      expect(secondKey).not.toBe(firstKey);
    });
  });
});
