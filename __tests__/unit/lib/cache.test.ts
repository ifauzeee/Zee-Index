import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/kv", () => ({
  kv: {
    scanKeys: vi.fn(),
    del: vi.fn(),
    get: vi.fn(),
    incr: vi.fn(),
  },
}));

vi.mock("@/lib/memory-cache", () => ({
  memoryCache: {
    deleteByPrefix: vi.fn(),
    delete: vi.fn(),
  },
}));

import { kv } from "@/lib/kv";
import { memoryCache } from "@/lib/memory-cache";
import {
  getSearchCacheVersion,
  invalidateFolderCache,
  invalidateSearchCache,
} from "@/lib/cache";

describe("lib/cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("invalidates matching redis and memory keys", async () => {
    vi.mocked(kv.scanKeys)
      .mockResolvedValueOnce(["k1", "k2"])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(["k3"])
      .mockResolvedValueOnce([]);

    await invalidateFolderCache("folder-123");

    expect(kv.scanKeys).toHaveBeenNthCalledWith(
      1,
      "zee-index:folder-content-v3:*:folder-123:*",
    );
    expect(kv.scanKeys).toHaveBeenNthCalledWith(
      2,
      "zee-index:folder-path-v7:*",
    );
    expect(kv.scanKeys).toHaveBeenNthCalledWith(3, "zee-index:folder-tree*");
    expect(kv.scanKeys).toHaveBeenNthCalledWith(
      4,
      "gdrive:file-details-v2:*:folder-123",
    );

    expect(kv.del).toHaveBeenCalledTimes(2);
    expect(kv.del).toHaveBeenNthCalledWith(1, "k1", "k2");
    expect(kv.del).toHaveBeenNthCalledWith(2, "k3");

    expect(memoryCache.deleteByPrefix).toHaveBeenCalledWith(
      "drive:folder:folder-123:",
    );
    expect(memoryCache.deleteByPrefix).toHaveBeenCalledWith(
      "folder-path:folder-123:",
    );
    expect(memoryCache.deleteByPrefix).toHaveBeenCalledWith(
      "auth:protected:folder-123",
    );
    expect(memoryCache.deleteByPrefix).toHaveBeenCalledWith(
      "auth:access:folder-123:",
    );
    expect(memoryCache.delete).toHaveBeenCalledWith(
      "auth:protected:folder-123",
    );
  });

  it("bumps the search cache version instead of scanning search keys", async () => {
    vi.mocked(kv.scanKeys).mockResolvedValue([]);

    await invalidateFolderCache("folder-123");

    expect(kv.incr).toHaveBeenCalledWith("search:cache-version");
    expect(kv.scanKeys).not.toHaveBeenCalledWith("search:*");
  });

  it("invalidates search results by advancing their version", async () => {
    await invalidateSearchCache();

    expect(kv.incr).toHaveBeenCalledWith("search:cache-version");
    expect(kv.scanKeys).not.toHaveBeenCalled();
  });

  it("reads the current search cache version", async () => {
    vi.mocked(kv.get).mockResolvedValue(7);

    await expect(getSearchCacheVersion()).resolves.toBe(7);
  });

  it("swallows errors and logs them", async () => {
    vi.mocked(kv.scanKeys).mockRejectedValueOnce(new Error("scan failed"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(invalidateFolderCache("folder-err")).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalled();

    errorSpy.mockRestore();
  });
});
