import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetVerifiedSession, mockIsRestricted, mockKv } = vi.hoisted(() => ({
  mockGetVerifiedSession: vi.fn(),
  mockIsRestricted: vi.fn(),
  mockKv: {
    smembers: vi.fn(),
    sadd: vi.fn(),
    srem: vi.fn(),
    scard: vi.fn(),
  },
}));

vi.mock("@/lib/verified-session", () => ({
  getVerifiedSession: mockGetVerifiedSession,
}));

vi.mock("@/lib/viewer-access", () => ({
  getViewerRestriction: async () => mockIsRestricted,
}));

vi.mock("@/lib/kv", () => ({ kv: mockKv }));

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

import { addTag, getTags, removeTag } from "@/app/actions/tags";

const SESSION = { user: { email: "editor@example.com", role: "EDITOR" } };

describe("app/actions/tags", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVerifiedSession.mockResolvedValue(SESSION);
    mockIsRestricted.mockResolvedValue(false);
    mockKv.scard.mockResolvedValue(0);
  });

  it("refuses every action when there is no verified session", async () => {
    mockGetVerifiedSession.mockResolvedValue(null);

    await expect(getTags("file-1")).rejects.toThrow("accessDenied");
    await expect(addTag("file-1", "tag")).rejects.toThrow("accessDenied");
    await expect(removeTag("file-1", "tag")).rejects.toThrow("accessDenied");
    expect(mockKv.sadd).not.toHaveBeenCalled();
    expect(mockKv.srem).not.toHaveBeenCalled();
  });

  it("refuses access to a file the user cannot reach", async () => {
    mockIsRestricted.mockResolvedValue(true);

    await expect(addTag("protected-id", "tag")).rejects.toThrow("accessDenied");
    expect(mockKv.sadd).not.toHaveBeenCalled();
  });

  it.each(["USER", "GUEST"])(
    "lets a %s read but not change tags",
    async (role) => {
      mockGetVerifiedSession.mockResolvedValue({
        user: { email: "user@example.com", role },
      });
      mockKv.smembers.mockResolvedValue(["a"]);

      await expect(getTags("file-1")).resolves.toEqual({ tags: ["a"] });
      await expect(addTag("file-1", "b")).rejects.toThrow("accessDenied");
      await expect(removeTag("file-1", "a")).rejects.toThrow("accessDenied");
      expect(mockKv.sadd).not.toHaveBeenCalled();
      expect(mockKv.srem).not.toHaveBeenCalled();
    },
  );

  it("rejects a file id that is not a plain Drive id", async () => {
    await expect(getTags("../../evil key")).rejects.toThrow("invalidInput");
    expect(mockKv.smembers).not.toHaveBeenCalled();
  });

  it("rejects a tag longer than the limit", async () => {
    await expect(addTag("file-1", "x".repeat(65))).rejects.toThrow(
      "invalidInput",
    );
    expect(mockKv.sadd).not.toHaveBeenCalled();
  });

  it("rejects adding when the tag limit is reached", async () => {
    mockKv.scard.mockResolvedValue(32);

    await expect(addTag("file-1", "one-more")).rejects.toThrow("tagLimit");
    expect(mockKv.sadd).not.toHaveBeenCalled();
  });

  it("reads, adds and removes tags for an allowed file", async () => {
    mockKv.smembers.mockResolvedValue(["a"]);
    await expect(getTags("file-1")).resolves.toEqual({ tags: ["a"] });

    await expect(addTag("file-1", " b ")).resolves.toEqual({ success: true });
    expect(mockKv.sadd).toHaveBeenCalledWith("zee_tags:file-1", "b");

    await expect(removeTag("file-1", "a")).resolves.toEqual({ success: true });
    expect(mockKv.srem).toHaveBeenCalledWith("zee_tags:file-1", "a");
  });
});
