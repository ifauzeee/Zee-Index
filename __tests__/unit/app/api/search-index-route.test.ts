// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findUnique: vi.fn(),
  indexFileContent: vi.fn(),
  indexAllPendingContent: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/ratelimit", () => ({
  checkRateLimit: async () => ({ success: true }),
  createRateLimitResponse: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: { fileIndex: { findUnique: mocks.findUnique } },
}));
vi.mock("@/lib/search/indexer", () => ({
  indexFileContent: mocks.indexFileContent,
  indexAllPendingContent: mocks.indexAllPendingContent,
}));

import { POST } from "@/app/api/search/index/route";

const post = (body: object): Promise<Response> =>
  POST(
    new NextRequest("http://localhost:3000/api/search/index", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) },
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({
    user: { email: "a@example.com", role: "ADMIN" },
  });
});

it("indexes one file, also above 2 GiB", async () => {
  mocks.findUnique.mockResolvedValue({
    id: "f1",
    name: "a.pdf",
    mimeType: "application/pdf",
    size: BigInt(3_000_000_000),
  });
  mocks.indexFileContent.mockResolvedValue(true);

  const response = await post({ fileId: "f1" });

  expect(await response.json()).toEqual({
    indexed: true,
    fileId: "f1",
    fileName: "a.pdf",
  });
  expect(mocks.indexFileContent).toHaveBeenCalledWith(
    "f1",
    "a.pdf",
    "application/pdf",
    3_000_000_000,
  );
});

it("answers 404 for a file that is not in the index", async () => {
  mocks.findUnique.mockResolvedValue(null);

  expect((await post({ fileId: "nope" })).status).toBe(404);
});

it("starts a full run only when asked for it by an admin", async () => {
  mocks.indexAllPendingContent.mockResolvedValue({ indexed: 2 });

  expect((await post({})).status).toBe(400);
  expect(mocks.indexAllPendingContent).not.toHaveBeenCalled();
  expect(await (await post({ all: true })).json()).toEqual({ indexed: 2 });

  mocks.auth.mockResolvedValue({
    user: { email: "u@example.com", role: "USER" },
  });
  expect((await post({ all: true })).status).toBe(403);
  expect(mocks.indexAllPendingContent).toHaveBeenCalledTimes(1);
});
