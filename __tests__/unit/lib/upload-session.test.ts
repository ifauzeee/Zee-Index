import { expect, it, vi } from "vitest";

vi.mock("@/lib/kv", async () => {
  const { InMemoryKV } = await import("@/lib/kv/memory-kv");
  return { kv: new InMemoryKV() };
});

import {
  createDriveUploadUrl,
  resolveDriveUploadUrl,
} from "@/lib/drive/upload-session";

it("gives the address back to its owner only", async () => {
  const google = "https://www.googleapis.com/upload/drive/v3/files?upload_id=1";
  const url = await createDriveUploadUrl(google, "a@example.com");

  expect(url).not.toContain("googleapis");
  expect(await resolveDriveUploadUrl(url, "a@example.com")).toBe(google);
  expect(await resolveDriveUploadUrl(url, "b@example.com")).toBeNull();
  expect(await resolveDriveUploadUrl(google, "a@example.com")).toBeNull();
});
