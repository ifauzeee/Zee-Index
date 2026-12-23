import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  isRestricted: vi.fn(),
  findPins: vi.fn(),
  getStorageDetails: vi.fn(),
}));

vi.mock("@/lib/verified-session", () => ({
  getVerifiedSession: mocks.session,
}));
vi.mock("@/lib/viewer-access", () => ({
  getViewerRestriction: async () => mocks.isRestricted,
}));
vi.mock("@/lib/db", () => ({
  db: {
    pinnedFolder: { findMany: mocks.findPins, deleteMany: vi.fn() },
    activityLog: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(57),
    },
  },
}));
vi.mock("@/lib/activityLogger", () => ({ mapDbActivityLog: vi.fn() }));
vi.mock("@/lib/drive", () => ({
  getStorageDetails: mocks.getStorageDetails,
  getFileDetailsFromDrive: async (id: string) => ({ id, isFolder: true }),
}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

import { getDashboardData } from "@/app/actions/dashboard";
import { getPinnedFolders } from "@/app/actions/pinned";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue(null);
  mocks.getStorageDetails.mockResolvedValue({ usage: 0 });
});

describe("getPinnedFolders", () => {
  it("leaves out folders the visitor may not open", async () => {
    mocks.findPins.mockResolvedValue([
      { folderId: "open" },
      { folderId: "secret" },
    ]);
    mocks.isRestricted.mockImplementation(
      async (id: string) => id === "secret",
    );

    const folders = await getPinnedFolders();

    expect(folders.map((f) => f.id)).toEqual(["open"]);
  });
});

describe("getDashboardData", () => {
  it.each([null, { user: { email: "g@guest.local", role: "GUEST" } }])(
    "refuses anonymous visitors and guests without calling Drive",
    async (session) => {
      mocks.session.mockResolvedValue(session);

      await expect(getDashboardData()).rejects.toThrow("accessDenied");
      expect(mocks.getStorageDetails).not.toHaveBeenCalled();
    },
  );

  it("answers a signed-in user", async () => {
    mocks.session.mockResolvedValue({
      user: { email: "u@example.com", role: "USER" },
    });

    await expect(getDashboardData()).resolves.toMatchObject({
      downloadCount: 57,
    });
  });
});
