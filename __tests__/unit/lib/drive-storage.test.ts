import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchWithRetry: vi.fn(),
  getAccessToken: vi.fn(),
  getAllDescendantFolders: vi.fn(),
  getRootFolderId: vi.fn(),
}));

vi.mock("@/lib/drive/client", () => ({
  fetchWithRetry: mocks.fetchWithRetry,
}));
vi.mock("@/lib/drive/auth", () => ({
  getAccessToken: mocks.getAccessToken,
}));
vi.mock("@/lib/drive/fetchers", () => ({
  getAllDescendantFolders: mocks.getAllDescendantFolders,
}));
vi.mock("@/lib/config", () => ({
  getRootFolderId: mocks.getRootFolderId,
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => Promise<unknown>) => fn,
}));

import { getStorageDetails } from "@/lib/drive/storage";

function jsonResponse(body: unknown) {
  return {
    ok: true,
    json: () => Promise.resolve(body),
  };
}

describe("getStorageDetails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAccessToken.mockResolvedValue("token");
    mocks.getRootFolderId.mockResolvedValue(null);
  });

  it("follows nextPageToken for the storage breakdown", async () => {
    mocks.fetchWithRetry
      .mockResolvedValueOnce(
        jsonResponse({ storageQuota: { usage: "123", limit: "456" } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          files: [
            {
              id: "one",
              name: "one.mp4",
              mimeType: "video/mp4",
              size: "100",
            },
          ],
          nextPageToken: "page-2",
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          files: [
            {
              id: "two",
              name: "two.jpg",
              mimeType: "image/jpeg",
              size: "23",
            },
          ],
        }),
      );

    const details = await getStorageDetails();

    expect(details.largestFiles.map((file) => file.id)).toEqual(["one", "two"]);
    expect(details.breakdown).toEqual(
      expect.arrayContaining([
        { type: "Video", count: 1, size: 100 },
        { type: "Gambar", count: 1, size: 23 },
      ]),
    );

    const firstFilesUrl = mocks.fetchWithRetry.mock.calls[1][0] as string;
    // Google only sends the token when it is asked for.
    expect(new URL(firstFilesUrl).searchParams.get("fields")).toContain(
      "nextPageToken",
    );
    const secondFilesUrl = mocks.fetchWithRetry.mock.calls[2][0] as string;
    expect(new URL(secondFilesUrl).searchParams.get("pageToken")).toBe(
      "page-2",
    );
  });

  it("accepts a fraction in STORAGE_LIMIT_GB", async () => {
    vi.stubEnv("STORAGE_LIMIT_GB", "1.5");
    mocks.fetchWithRetry
      .mockResolvedValueOnce(jsonResponse({}))
      .mockResolvedValueOnce(jsonResponse({ files: [] }));

    expect((await getStorageDetails()).limit).toBe(1.5 * 1024 ** 3);
    vi.unstubAllEnvs();
  });

  it("treats missing or malformed quota values as zero", async () => {
    mocks.fetchWithRetry
      .mockResolvedValueOnce(
        jsonResponse({ storageQuota: { usage: "not-a-number" } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          files: [
            {
              id: "odd",
              name: "odd.bin",
              mimeType: "application/octet-stream",
              size: "abc",
            },
          ],
        }),
      );

    const details = await getStorageDetails();

    expect(details.usage).toBe(0);
    expect(details.limit).toBe(0);
    expect(details.breakdown).toEqual([{ type: "Lainnya", count: 1, size: 0 }]);
  });
});
