import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetVerifiedSession, mockKv, mockIsRestricted, mockGetFileDetails } =
  vi.hoisted(() => ({
    mockIsRestricted: vi.fn(),
    mockGetFileDetails: vi.fn(),
    mockGetVerifiedSession: vi.fn(),
    mockKv: { smembers: vi.fn(), sadd: vi.fn(), srem: vi.fn(), scard: vi.fn() },
  }));

vi.mock("@/lib/verified-session", () => ({
  getVerifiedSession: mockGetVerifiedSession,
}));

vi.mock("@/lib/kv", () => ({ kv: mockKv }));

vi.mock("@/lib/viewer-access", () => ({
  getViewerRestriction: async () => mockIsRestricted,
}));

vi.mock("@/lib/drive", () => ({
  getFileDetailsFromDrive: mockGetFileDetails,
}));

vi.mock("@/lib/db", () => ({
  db: { protectedFolder: { findMany: vi.fn().mockResolvedValue([]) } },
}));

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: () => unknown) => fn,
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

import {
  addFavorite,
  getFavorites,
  removeFavorite,
} from "@/app/actions/favorites";

const SESSION = { user: { email: "user@example.com", role: "USER" } };

describe("app/actions/favorites mutations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVerifiedSession.mockResolvedValue(SESSION);
    mockKv.scard.mockResolvedValue(0);
    mockIsRestricted.mockResolvedValue(false);
  });

  it("refuses anonymous callers", async () => {
    mockGetVerifiedSession.mockResolvedValue(null);

    await expect(addFavorite("file-1")).rejects.toThrow("accessDenied");
    await expect(removeFavorite("file-1")).rejects.toThrow("accessDenied");
    expect(mockKv.sadd).not.toHaveBeenCalled();
  });

  it("rejects a file id that is not a plain Drive id", async () => {
    await expect(addFavorite("../../evil")).rejects.toThrow("invalidInput");
    expect(mockKv.sadd).not.toHaveBeenCalled();
  });

  it("stops at the favorites cap", async () => {
    mockKv.scard.mockResolvedValue(200);

    await expect(addFavorite("file-1")).rejects.toThrow("favoritesLimit");
    expect(mockKv.sadd).not.toHaveBeenCalled();
  });

  it("refuses a file the caller may not open", async () => {
    mockIsRestricted.mockResolvedValue(true);

    await expect(addFavorite("secret")).rejects.toThrow("accessDenied");
    expect(mockKv.sadd).not.toHaveBeenCalled();
  });

  it("leaves out favorites the caller may no longer open", async () => {
    mockKv.smembers.mockResolvedValue(["open", "secret"]);
    mockGetFileDetails.mockImplementation(async (id: string) => ({
      id,
      name: id,
      mimeType: "text/plain",
    }));
    mockIsRestricted.mockImplementation(async (id: string) => id === "secret");

    const files = await getFavorites();

    expect(files.map((f) => f.id)).toEqual(["open"]);
    expect(mockKv.srem).not.toHaveBeenCalled();
  });

  it("adds under the caller's own key", async () => {
    await expect(addFavorite("file-1")).resolves.toMatchObject({
      success: true,
    });
    expect(mockKv.sadd).toHaveBeenCalledWith(
      "user:user@example.com:favorites",
      "file-1",
    );
  });
});
