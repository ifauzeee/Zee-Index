import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/kv", () => ({
  kv: {
    get: vi.fn(),
    set: vi.fn().mockResolvedValue("OK"),
    del: vi.fn(),
    scanKeys: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("@/lib/config", () => ({
  getAppCredentials: vi.fn(),
}));

import { getAccessToken, invalidateAccessToken } from "@/lib/drive/auth";
import { kv } from "@/lib/kv";
import { getAppCredentials } from "@/lib/config";
import { REDIS_KEYS } from "@/lib/constants";

describe("lib/drive/auth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("invalidateAccessToken", () => {
    it("deletes the token under the dynamic cache key", async () => {
      (getAppCredentials as any).mockResolvedValue({
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        refreshToken: "test-refresh-token",
      });

      await invalidateAccessToken();

      const deletedKeys = (kv.del as any).mock.calls[0];
      expect(deletedKeys).toEqual(
        expect.arrayContaining([
          REDIS_KEYS.ACCESS_TOKEN,
          `${REDIS_KEYS.ACCESS_TOKEN}:test-refre`,
        ]),
      );
    });

    it("also deletes token keys left by previous credentials", async () => {
      (getAppCredentials as any).mockResolvedValue({
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        refreshToken: "test-refresh-token",
      });
      (kv.scanKeys as any).mockResolvedValue([
        `${REDIS_KEYS.ACCESS_TOKEN}:oldrefresh`,
      ]);

      await invalidateAccessToken();

      const deletedKeys = (kv.del as any).mock.calls[0];
      expect(deletedKeys).toEqual(
        expect.arrayContaining([
          REDIS_KEYS.ACCESS_TOKEN,
          `${REDIS_KEYS.ACCESS_TOKEN}:test-refre`,
          `${REDIS_KEYS.ACCESS_TOKEN}:oldrefresh`,
        ]),
      );
    });
  });

  describe("getAccessToken", () => {
    it("returns cached token if available", async () => {
      (kv.get as any).mockResolvedValue("cached-access-token");
      (getAppCredentials as any).mockResolvedValue({
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        refreshToken: "test-refresh-token",
      });

      const token = await getAccessToken();
      expect(token).toBe("cached-access-token");
      expect(kv.get).toHaveBeenCalledWith(
        `${REDIS_KEYS.ACCESS_TOKEN}:test-refre`,
      );
    });

    it("fetches new token when cache is empty", async () => {
      (kv.get as any).mockResolvedValue(null);
      (getAppCredentials as any).mockResolvedValue({
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        refreshToken: "test-refresh-token",
      });

      const mockResponse = {
        ok: true,
        json: async () => ({
          access_token: "new-access-token",
          expires_in: 3600,
        }),
      };
      global.fetch = vi.fn().mockResolvedValue(mockResponse);

      const token = await getAccessToken();
      expect(token).toBe("new-access-token");
      expect(kv.set).toHaveBeenCalledWith(
        `${REDIS_KEYS.ACCESS_TOKEN}:test-refre`,
        "new-access-token",
        expect.any(Object),
      );
    });

    it("shares one refresh between simultaneous requests", async () => {
      (kv.get as any).mockResolvedValue(null);
      (getAppCredentials as any).mockResolvedValue({
        clientId: "id",
        clientSecret: "secret",
        refreshToken: "shared-refresh-token",
      });
      global.fetch = vi
        .fn()
        .mockImplementation(async () =>
          Response.json({ access_token: "one", expires_in: 3600 }),
        );

      const tokens = await Promise.all([
        getAccessToken(),
        getAccessToken(),
        getAccessToken(),
      ]);

      expect(tokens).toEqual(["one", "one", "one"]);
      expect(global.fetch).toHaveBeenCalledTimes(1);
      await getAccessToken();
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it("reports an HTML error page as a failed login", async () => {
      (kv.get as any).mockResolvedValue(null);
      (getAppCredentials as any).mockResolvedValue({
        clientId: "id",
        clientSecret: "secret",
        refreshToken: "token",
      });
      global.fetch = vi
        .fn()
        .mockResolvedValue(new Response("<html>", { status: 502 }));

      await expect(getAccessToken()).rejects.not.toBeInstanceOf(SyntaxError);
    });

    it("throws error when app is not configured", async () => {
      (kv.get as any).mockResolvedValue(null);
      (getAppCredentials as any).mockResolvedValue(null);

      await expect(getAccessToken()).rejects.toThrow();
    });

    it("throws error on OAuth failure", async () => {
      (kv.get as any).mockResolvedValue(null);
      (getAppCredentials as any).mockResolvedValue({
        clientId: "id",
        clientSecret: "secret",
        refreshToken: "token",
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({
          error: "invalid_client",
          error_description: "Client not authorized",
        }),
      });

      await expect(getAccessToken()).rejects.toThrow("Client not authorized");
    });

    it("clears credentials on invalid_grant error", async () => {
      (kv.get as any).mockResolvedValue(null);
      (getAppCredentials as any).mockResolvedValue({
        clientId: "id",
        clientSecret: "secret",
        refreshToken: "token",
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({
          error: "invalid_grant",
        }),
      });

      await expect(getAccessToken()).rejects.toThrow();
    });

    it("handles KV cache errors gracefully", async () => {
      (kv.get as any).mockRejectedValue(new Error("Redis down"));
      (getAppCredentials as any).mockResolvedValue({
        clientId: "id",
        clientSecret: "secret",
        refreshToken: "token",
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          access_token: "fallback-token",
          expires_in: 3600,
        }),
      });

      const token = await getAccessToken();
      expect(token).toBe("fallback-token");
    });

    it("fetches a fresh token after invalidation instead of reusing the stale cache", async () => {
      const store = new Map<string, string>();
      const dynamicKey = `${REDIS_KEYS.ACCESS_TOKEN}:test-refre`;

      (getAppCredentials as any).mockResolvedValue({
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        refreshToken: "test-refresh-token",
      });
      (kv.get as any).mockImplementation(
        async (key: string) => store.get(key) ?? null,
      );
      (kv.set as any).mockImplementation(async (key: string, value: string) => {
        store.set(key, value);
        return "OK";
      });
      (kv.del as any).mockImplementation(async (...keys: string[]) => {
        keys.forEach((key) => store.delete(key));
        return keys.length;
      });
      (kv.scanKeys as any).mockImplementation(async (pattern: string) =>
        [...store.keys()].filter((key) =>
          key.startsWith(
            pattern.endsWith("*") ? pattern.slice(0, -1) : pattern,
          ),
        ),
      );

      store.set(dynamicKey, "stale-token");
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          access_token: "fresh-token",
          expires_in: 3600,
        }),
      });

      expect(await getAccessToken()).toBe("stale-token");
      await invalidateAccessToken();
      expect(await getAccessToken()).toBe("fresh-token");
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });
  });
});
