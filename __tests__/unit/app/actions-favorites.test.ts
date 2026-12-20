import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetVerifiedSession, mockKv } = vi.hoisted(() => ({
  mockGetVerifiedSession: vi.fn(),
  mockKv: { smembers: vi.fn(), sadd: vi.fn(), srem: vi.fn(), scard: vi.fn() },
}));

vi.mock("@/lib/verified-session", () => ({
  getVerifiedSession: mockGetVerifiedSession,
}));

vi.mock("@/lib/kv", () => ({ kv: mockKv }));

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: () => unknown) => fn,
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

import { addFavorite, removeFavorite } from "@/app/actions/favorites";

const SESSION = { user: { email: "user@example.com", role: "USER" } };

describe("app/actions/favorites mutations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVerifiedSession.mockResolvedValue(SESSION);
    mockKv.scard.mockResolvedValue(0);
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
