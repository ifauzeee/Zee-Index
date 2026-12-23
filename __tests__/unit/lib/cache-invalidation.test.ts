import { expect, it, vi } from "vitest";

vi.mock("@/lib/kv", async () => {
  const { InMemoryKV } = await import("@/lib/kv/memory-kv");
  return { kv: new InMemoryKV() };
});
vi.mock("@/lib/drive/auth", () => ({
  getAccessToken: vi.fn().mockResolvedValue("token"),
  getCredentialHash: vi.fn().mockResolvedValue("credhash"),
}));

import { invalidateFolderCache } from "@/lib/cache";
import { listFilesFromDrive } from "@/lib/drive/fetchers";
import { kv } from "@/lib/kv";

// Runs the real key builder against the real store: a mocked KV hid that the
// invalidation pattern never matched.
it("removes the cached listing of the changed folder only", async () => {
  global.fetch = vi.fn().mockImplementation(async () =>
    Response.json({
      files: [{ id: "f1", name: "a.txt", mimeType: "text/plain" }],
    }),
  );
  await listFilesFromDrive("folder-a");
  await listFilesFromDrive("folder-b");
  const before = await kv.keys("zee-index:folder-content-v3:*");
  expect(before).toHaveLength(2);

  await invalidateFolderCache("folder-a");

  const after = await kv.keys("zee-index:folder-content-v3:*");
  expect(after).toEqual(before.filter((key) => key.includes("folder-b")));
});
