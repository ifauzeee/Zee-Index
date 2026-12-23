import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetVerifiedSession,
  mockFavorite,
  mockIsRestricted,
  mockGetFileDetails,
} = vi.hoisted(() => ({
  mockIsRestricted: vi.fn(),
  mockGetFileDetails: vi.fn(),
  mockGetVerifiedSession: vi.fn(),
  mockFavorite: {
    findMany: vi.fn(),
    createMany: vi.fn(),
    deleteMany: vi.fn(),
    count: vi.fn(),
  },
}));

vi.mock("@/lib/verified-session", () => ({
  getVerifiedSession: mockGetVerifiedSession,
}));

vi.mock("@/lib/viewer-access", () => ({
  getViewerRestriction: async () => mockIsRestricted,
}));

vi.mock("@/lib/drive", () => ({
  getFileDetailsFromDrive: mockGetFileDetails,
}));

vi.mock("@/lib/db", () => ({
  db: {
    protectedFolder: { findMany: vi.fn().mockResolvedValue([]) },
    favorite: mockFavorite,
  },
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
    mockFavorite.count.mockResolvedValue(0);
    mockIsRestricted.mockResolvedValue(false);
  });

  it("stores nothing for guests", async () => {
    mockGetVerifiedSession.mockResolvedValue({
      user: { email: "guest_1@guest.local", role: "GUEST", isGuest: true },
    });

    await expect(addFavorite("file-1")).rejects.toThrow("accessDenied");
    expect(mockFavorite.createMany).not.toHaveBeenCalled();
  });

  it("refuses anonymous callers", async () => {
    mockGetVerifiedSession.mockResolvedValue(null);

    await expect(addFavorite("file-1")).rejects.toThrow("accessDenied");
    await expect(removeFavorite("file-1")).rejects.toThrow("accessDenied");
    expect(mockFavorite.createMany).not.toHaveBeenCalled();
  });

  it("rejects a file id that is not a plain Drive id", async () => {
    await expect(addFavorite("../../evil")).rejects.toThrow("invalidInput");
    expect(mockFavorite.createMany).not.toHaveBeenCalled();
  });

  it("stops at the favorites cap", async () => {
    mockFavorite.count.mockResolvedValue(200);

    await expect(addFavorite("file-1")).rejects.toThrow("favoritesLimit");
    expect(mockFavorite.createMany).not.toHaveBeenCalled();
  });

  it("refuses a file the caller may not open", async () => {
    mockIsRestricted.mockResolvedValue(true);

    await expect(addFavorite("secret")).rejects.toThrow("accessDenied");
    expect(mockFavorite.createMany).not.toHaveBeenCalled();
  });

  it("leaves out favorites the caller may no longer open", async () => {
    mockFavorite.findMany.mockResolvedValue([
      { fileId: "open" },
      { fileId: "secret" },
    ]);
    mockGetFileDetails.mockImplementation(async (id: string) => ({
      id,
      name: id,
      mimeType: "text/plain",
    }));
    mockIsRestricted.mockImplementation(async (id: string) => id === "secret");

    const files = await getFavorites();

    expect(files.map((f) => f.id)).toEqual(["open"]);
    expect(mockFavorite.deleteMany).not.toHaveBeenCalled();
  });

  it("adds under the caller's own address", async () => {
    await expect(addFavorite("file-1")).resolves.toMatchObject({
      success: true,
    });
    expect(mockFavorite.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [{ email: "user@example.com", fileId: "file-1" }],
      }),
    );
  });
});
