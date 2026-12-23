import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "next-auth";

const { mockCollect, mockIsAccessRestricted } = vi.hoisted(() => ({
  mockCollect: vi.fn(),
  mockIsAccessRestricted: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [] }),
}));
vi.mock("@/lib/auth", () => ({ collectAccessTokens: mockCollect }));
vi.mock("@/lib/securityUtils", () => ({
  isAccessRestricted: mockIsAccessRestricted,
}));

import { getViewerRestriction } from "@/lib/viewer-access";

describe("getViewerRestriction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCollect.mockResolvedValue(["unlocked"]);
    mockIsAccessRestricted.mockResolvedValue(true);
  });

  it("checks with the visitor's unlocked folders and email", async () => {
    const session = { user: { email: "u@example.com", role: "USER" } };
    const isRestricted = await getViewerRestriction(session as Session);

    expect(await isRestricted("id")).toBe(true);
    expect(mockIsAccessRestricted).toHaveBeenCalledWith(
      "id",
      ["unlocked"],
      "u@example.com",
    );
  });

  it("never restricts an admin", async () => {
    const isRestricted = await getViewerRestriction({
      user: { email: "a@example.com", role: "ADMIN" },
    } as Session);

    expect(await isRestricted("id")).toBe(false);
    expect(mockIsAccessRestricted).not.toHaveBeenCalled();
  });
});
