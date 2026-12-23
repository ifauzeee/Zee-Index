import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetVerifiedSession, mockIsRestricted, mockTag } = vi.hoisted(
  () => ({
    mockGetVerifiedSession: vi.fn(),
    mockIsRestricted: vi.fn(),
    mockTag: {
      findMany: vi.fn(),
      createMany: vi.fn(),
      deleteMany: vi.fn(),
      count: vi.fn(),
    },
  }),
);

vi.mock("@/lib/verified-session", () => ({
  getVerifiedSession: mockGetVerifiedSession,
}));

vi.mock("@/lib/viewer-access", () => ({
  getViewerRestriction: async () => mockIsRestricted,
}));

vi.mock("@/lib/db", () => ({ db: { fileTag: mockTag } }));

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
    mockTag.count.mockResolvedValue(0);
  });

  it("refuses every action when there is no verified session", async () => {
    mockGetVerifiedSession.mockResolvedValue(null);

    await expect(getTags("file-1")).rejects.toThrow("accessDenied");
    await expect(addTag("file-1", "tag")).rejects.toThrow("accessDenied");
    await expect(removeTag("file-1", "tag")).rejects.toThrow("accessDenied");
    expect(mockTag.createMany).not.toHaveBeenCalled();
    expect(mockTag.deleteMany).not.toHaveBeenCalled();
  });

  it("refuses access to a file the user cannot reach", async () => {
    mockIsRestricted.mockResolvedValue(true);

    await expect(addTag("protected-id", "tag")).rejects.toThrow("accessDenied");
    expect(mockTag.createMany).not.toHaveBeenCalled();
  });

  it.each(["USER", "GUEST"])(
    "lets a %s read but not change tags",
    async (role) => {
      mockGetVerifiedSession.mockResolvedValue({
        user: { email: "user@example.com", role },
      });
      mockTag.findMany.mockResolvedValue([{ tag: "a" }]);

      await expect(getTags("file-1")).resolves.toEqual({ tags: ["a"] });
      await expect(addTag("file-1", "b")).rejects.toThrow("accessDenied");
      await expect(removeTag("file-1", "a")).rejects.toThrow("accessDenied");
      expect(mockTag.createMany).not.toHaveBeenCalled();
      expect(mockTag.deleteMany).not.toHaveBeenCalled();
    },
  );

  it("rejects a file id that is not a plain Drive id", async () => {
    await expect(getTags("../../evil key")).rejects.toThrow("invalidInput");
    expect(mockTag.findMany).not.toHaveBeenCalled();
  });

  it("rejects a tag longer than the limit", async () => {
    await expect(addTag("file-1", "x".repeat(65))).rejects.toThrow(
      "invalidInput",
    );
    expect(mockTag.createMany).not.toHaveBeenCalled();
  });

  it("rejects adding when the tag limit is reached", async () => {
    mockTag.count.mockResolvedValue(32);

    await expect(addTag("file-1", "one-more")).rejects.toThrow("tagLimit");
    expect(mockTag.createMany).not.toHaveBeenCalled();
  });

  it("reads, adds and removes tags for an allowed file", async () => {
    mockTag.findMany.mockResolvedValue([{ tag: "a" }]);
    await expect(getTags("file-1")).resolves.toEqual({ tags: ["a"] });

    await expect(addTag("file-1", " b ")).resolves.toEqual({ success: true });
    expect(mockTag.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [{ fileId: "file-1", tag: "b" }] }),
    );

    await expect(removeTag("file-1", "a")).resolves.toEqual({ success: true });
    expect(mockTag.deleteMany).toHaveBeenCalledWith({
      where: { fileId: "file-1", tag: "a" },
    });
  });
});
