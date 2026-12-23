// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryKV } from "@/lib/kv/memory-kv";

const state = vi.hoisted(() => ({
  kv: null as unknown,
  tables: {} as Record<string, unknown[]>,
}));

vi.mock("@/lib/kv", () => ({
  get kv() {
    return state.kv;
  },
}));
vi.mock("@/lib/db", () => {
  const table = (name: string) => ({
    createMany: async ({ data }: { data: unknown[] }) => {
      state.tables[name] = [...(state.tables[name] ?? []), ...data];
    },
  });
  const tables = {
    manualDrive: table("manualDrive"),
    fileRequest: table("fileRequest"),
    accessRequest: table("accessRequest"),
    favorite: table("favorite"),
    fileTag: table("fileTag"),
    pinnedFolder: table("pinnedFolder"),
    adminConfig: {
      findUnique: async () => state.tables.marker?.[0] ?? null,
      create: async ({ data }: { data: unknown }) => {
        state.tables.marker = [data];
      },
    },
    $executeRaw: vi.fn(),
  };
  return {
    db: {
      ...tables,
      $transaction: async (work: (tx: typeof tables) => unknown) =>
        work(tables),
    },
  };
});

const link = {
  token: "live",
  folderId: "inbox",
  folderName: "Inbox",
  title: "Homework",
  createdAt: 1000,
  expiresAt: Date.now() + 60_000,
  type: "file-request",
};
const access = { folderId: "f1", email: "u@example.com", folderName: "F" };

let kv: InMemoryKV;

/** A fresh copy of the module, as in a newly started process. */
async function start() {
  vi.resetModules();
  return import("@/lib/durable-data");
}

describe("copying the old Redis data", () => {
  beforeEach(async () => {
    vi.stubEnv("REDIS_URL", "redis://test");
    state.tables = {};
    state.kv = kv = new InMemoryKV();
    await kv.set("zee-index:manual-drives", [{ id: "d1", name: "Drive" }]);
    await kv.hset("zee-index:file-requests", {
      live: link,
      old: { ...link, token: "old", expiresAt: 1 },
    });
    await kv.sadd(
      "zee-index:access-requests:v3",
      JSON.stringify({ ...access, timestamp: 1 }),
      JSON.stringify({ ...access, folderName: "F\u0000", timestamp: 2 }),
      "[object Object]",
    );
    await kv.sadd("user:u@example.com:favorites", "file-1");
    await kv.sadd("zee_tags:file-1", "tax");
    await kv.sadd("zee-index:pinned-folders", "folder-1");
  });

  it("copies every kind of data once", async () => {
    await (await start()).durableDb();
    await (await start()).durableDb();

    expect(state.tables).toMatchObject({
      manualDrive: [{ id: "d1", name: "Drive" }],
      fileRequest: [{ token: "live", createdAt: new Date(1000) }],
      favorite: [{ email: "u@example.com", fileId: "file-1" }],
      fileTag: [{ fileId: "file-1", tag: "tax" }],
      pinnedFolder: [{ folderId: "folder-1" }],
    });
    // The newest comes first, so it wins over the older duplicate.
    expect(state.tables.accessRequest).toMatchObject([
      { createdAt: new Date(2), folderName: "F" },
      { createdAt: new Date(1) },
    ]);
  });

  it("tries again after Redis was unreachable", async () => {
    const { durableDb } = await start();
    const get = vi.spyOn(kv, "get").mockRejectedValueOnce(new Error("down"));

    await expect(durableDb()).rejects.toThrow("down");
    expect(state.tables.marker).toBeUndefined();

    await durableDb();
    expect(get).toHaveBeenCalledTimes(2);
    expect(state.tables.marker).toHaveLength(1);
  });

  it("does not mark the copy as done while Redis is not configured", async () => {
    vi.stubEnv("REDIS_URL", "");

    await (await start()).durableDb();

    expect(state.tables).toEqual({});
  });
});
