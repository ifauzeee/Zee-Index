// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

interface Where {
  token?: string;
  expiresAt?: { lte: Date };
}

const { auth, hash } = vi.hoisted(() => ({
  auth: vi.fn(),
  hash: new Map<string, unknown>(),
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/ratelimit", () => ({
  checkRateLimit: async () => ({ success: true }),
  createRateLimitResponse: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    fileRequest: {
      create: async ({ data }: { data: { token: string } }) =>
        hash.set(data.token, { createdAt: new Date(), ...data }),
      findMany: async () => [...hash.values()],
      deleteMany: async ({ where }: { where: Where }) => {
        for (const [token, row] of hash) {
          const { expiresAt } = row as { expiresAt: Date };
          if (token === where.token || expiresAt <= (where.expiresAt?.lte ?? 0))
            hash.delete(token);
        }
      },
    },
  },
}));

import { DELETE, GET, POST } from "@/app/api/file-request/route";

const call = (
  handler: typeof POST,
  method: string,
  body?: object,
): Promise<Response> =>
  handler(
    new NextRequest("http://localhost:3000/api/file-request", {
      method,
      headers: { "content-type": "application/json" },
      body: body && JSON.stringify(body),
    }),
    { params: Promise.resolve({}) },
  );
const request = {
  folderId: "local-storage:inbox",
  folderName: "Inbox",
  title: "Homework",
  expiresIn: 24,
};

beforeEach(() => {
  hash.clear();
  auth.mockResolvedValue({ user: { email: "a@example.com", role: "ADMIN" } });
});

it("creates, lists and deletes a request", async () => {
  const created = await (await call(POST, "POST", request)).json();
  expect(created.publicUrl).toMatch(new RegExp(`/request/${created.token}$`));

  const listed = await (await call(GET, "GET")).json();
  expect(listed).toMatchObject([
    { token: created.token, title: "Homework", createdBy: "a@example.com" },
  ]);

  await call(DELETE, "DELETE", { token: created.token });
  expect(await (await call(GET, "GET")).json()).toEqual([]);
});

it("drops expired requests from the list", async () => {
  await call(POST, "POST", request);
  const [[token, value]] = [...hash];
  hash.set(token, {
    ...(value as object),
    expiresAt: new Date(Date.now() - 1),
  });

  expect(await (await call(GET, "GET")).json()).toEqual([]);
  expect(hash.size).toBe(0);
});

it("refuses folders that cannot take an upload, and people who are not admins", async () => {
  const s3 = await call(POST, "POST", { ...request, folderId: "s3:inbox" });
  expect(s3.status).toBe(400);

  auth.mockResolvedValue({ user: { email: "e@example.com", role: "EDITOR" } });
  expect((await call(POST, "POST", request)).status).toBe(403);
  expect(hash.size).toBe(0);
});
