import { afterEach, expect, it, vi } from "vitest";

const redirect = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("redirected");
  }),
);
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/components/file-browser/FileBrowser", () => ({
  default: () => null,
}));
vi.mock("@/lib/storage", () => ({
  listAllFiles: async () => ({ files: [], nextPageToken: null }),
}));
vi.mock("@/lib/config", () => ({ getRootFolderId: async () => "drive-root" }));
vi.mock("@/lib/storage/providers", () => ({ getActiveProvider: () => null }));
vi.mock("@/lib/auth", () => ({
  isProtected: async () => false,
  isPrivateFolder: () => false,
}));
vi.mock("@/lib/db", () => ({
  db: { protectedFolder: { findMany: async () => [] } },
}));

import Home from "@/app/[locale]/(main)/page";

const open = () => Home({ params: Promise.resolve({ locale: "id" }) });

afterEach(() => {
  vi.unstubAllEnvs();
  redirect.mockClear();
});

it("opens the default source", async () => {
  vi.stubEnv("DEFAULT_STORAGE", "gd");
  await expect(open()).rejects.toThrow("redirected");
  expect(redirect).toHaveBeenCalledWith("/id/folder/drive-root");
});

it.each(["", "local", "s3"])(
  "stays on the home page for %j when that source is not set up",
  async (value) => {
    vi.stubEnv("DEFAULT_STORAGE", value);
    vi.stubEnv("NEXT_PUBLIC_ENABLE_LOCAL_STORAGE", "false");
    await open();
    expect(redirect).not.toHaveBeenCalled();
  },
);
