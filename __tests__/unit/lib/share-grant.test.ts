import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  jwtVerify: vi.fn(),
  kvGet: vi.fn(),
  kvSet: vi.fn(),
  kvIncr: vi.fn(),
  kvExpire: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  executeRaw: vi.fn(),
}));

vi.mock("jose", () => ({ jwtVerify: mocks.jwtVerify }));
vi.mock("@/lib/kv", () => ({
  kv: {
    get: mocks.kvGet,
    set: mocks.kvSet,
    incr: mocks.kvIncr,
    expire: mocks.kvExpire,
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/db", () => ({
  db: {
    shareLink: { findUnique: mocks.findUnique, update: mocks.update },
    $executeRaw: mocks.executeRaw,
  },
}));

import type { Session } from "next-auth";
import {
  idFromSharePath,
  isShareGrantFor,
  recordShareView,
  resolveShareGrant,
  shareGrantToken,
  sharedItemIds,
} from "@/lib/share-grant";

const RECORD = {
  jti: "jti-1",
  path: "/folder/parent/file/file-1/report.pdf",
  isCollection: false,
  revokedAt: null,
  expiresAt: new Date(Date.now() + 3_600_000),
  maxUses: null,
  views: 0,
  loginRequired: false,
};

describe("idFromSharePath", () => {
  it.each([
    ["/folder/parent/file/file-1/report.pdf", "file-1"],
    ["/folder/folder-1", "folder-1"],
    [
      "/folder/local-storage:docs/file/local-storage:docs/a.pdf/a.pdf",
      "local-storage:docs/a.pdf",
    ],
    ["/folder/local-storage:docs/team", "local-storage:docs/team"],
    ["/share/jti-1", null],
    ["/elsewhere", null],
  ])("%s -> %s", (path, expected) => {
    expect(idFromSharePath(path)).toBe(expected);
  });
});

describe("share grant tokens", () => {
  it("round-trips item ids", () => {
    const tokens = ["folder-token", shareGrantToken("a"), shareGrantToken("b")];
    expect(sharedItemIds(tokens)).toEqual(["a", "b"]);
    expect(isShareGrantFor(tokens, "a")).toBe(true);
    expect(isShareGrantFor(tokens, "folder-token")).toBe(false);
  });
});

describe("resolveShareGrant", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SHARE_SECRET_KEY = "x".repeat(32);
    mocks.jwtVerify.mockResolvedValue({ payload: { jti: "jti-1" } });
    mocks.kvGet.mockResolvedValue(null);
    mocks.findUnique.mockResolvedValue(RECORD);
  });

  it("grants exactly the shared file", async () => {
    const grant = await resolveShareGrant("token", null);
    expect(grant).toMatchObject({ ok: true, itemIds: ["file-1"] });
  });

  it("grants every item of a collection", async () => {
    mocks.findUnique.mockResolvedValue({
      ...RECORD,
      isCollection: true,
      path: "/share/jti-1",
    });
    mocks.kvGet.mockImplementation(async (key: string) =>
      key.includes("share-items")
        ? [
            {
              id: "a",
              name: "a",
              mimeType: "x",
              modifiedTime: "",
              createdTime: "",
              webViewLink: "",
              trashed: false,
              hasThumbnail: false,
              isFolder: false,
            },
            {
              id: "b",
              name: "b",
              mimeType: "x",
              modifiedTime: "",
              createdTime: "",
              webViewLink: "",
              trashed: false,
              hasThumbnail: false,
              isFolder: true,
            },
          ]
        : null,
    );

    const grant = await resolveShareGrant("token", null);
    expect(grant).toMatchObject({ ok: true, itemIds: ["a", "b"] });
  });

  it.each([
    ["invalid", () => mocks.jwtVerify.mockRejectedValue(new Error("bad"))],
    ["revoked", () => mocks.findUnique.mockResolvedValue(null)],
    [
      "invalid",
      () =>
        mocks.findUnique.mockResolvedValue({
          ...RECORD,
          expiresAt: new Date(Date.now() - 1000),
        }),
    ],
    [
      "revoked",
      () =>
        mocks.findUnique.mockResolvedValue({
          ...RECORD,
          revokedAt: new Date(),
        }),
    ],
    [
      "max_uses",
      () =>
        mocks.findUnique.mockResolvedValue({ ...RECORD, maxUses: 3, views: 3 }),
    ],
    [
      "login_required",
      () =>
        mocks.findUnique.mockResolvedValue({ ...RECORD, loginRequired: true }),
    ],
  ])("refuses with %s", async (reason, setup) => {
    setup();
    expect(await resolveShareGrant("token", null)).toEqual({
      ok: false,
      reason,
    });
  });
});

describe("resolveShareGrant viewers", () => {
  const session = (user: object) => ({ user }) as unknown as Session;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.jwtVerify.mockResolvedValue({ payload: { jti: "jti-1" } });
  });

  it("keeps a used-up link open for the viewer who was just counted", async () => {
    mocks.findUnique.mockResolvedValue({ ...RECORD, maxUses: 1, views: 1 });
    mocks.kvGet.mockImplementation(
      async (key: string) => key === "share:counted:jti-1:a@example.com",
    );

    const viewer = session({ email: "a@example.com", role: "USER" });
    const other = session({ email: "b@example.com", role: "USER" });
    expect(await resolveShareGrant("token", viewer)).toMatchObject({
      ok: true,
    });
    expect(await resolveShareGrant("token", other)).toEqual({
      ok: false,
      reason: "max_uses",
    });
  });

  it("does not accept a guest where an account is required", async () => {
    mocks.findUnique.mockResolvedValue({ ...RECORD, loginRequired: true });

    const guest = session({ email: "g@guest.local", role: "GUEST" });
    expect(await resolveShareGrant("token", guest)).toEqual({
      ok: false,
      reason: "login_required",
    });
  });
});

describe("recordShareView", () => {
  beforeEach(() => vi.clearAllMocks());

  it("counts a viewer once per window", async () => {
    mocks.kvIncr.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    mocks.executeRaw.mockResolvedValue(1);

    await recordShareView("jti-1", "203.0.113.9");
    await recordShareView("jti-1", "203.0.113.9");

    expect(mocks.executeRaw).toHaveBeenCalledTimes(1);
  });

  it("refuses the view when the atomic increment finds the limit reached", async () => {
    mocks.kvIncr.mockResolvedValue(1);
    mocks.executeRaw.mockResolvedValue(0);

    await expect(recordShareView("jti-1", "203.0.113.9")).resolves.toBe(
      "limit_reached",
    );
  });

  it("does not touch the database for a viewer inside the dedupe window", async () => {
    mocks.kvIncr.mockResolvedValue(2);

    await expect(recordShareView("jti-1", "203.0.113.9")).resolves.toBe(
      "already_counted",
    );
    expect(mocks.executeRaw).not.toHaveBeenCalled();
  });
});
