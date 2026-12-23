import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockFindUnique } = vi.hoisted(() => ({ mockFindUnique: vi.fn() }));

vi.mock("@/lib/db", () => ({
  db: { fileRequest: { findUnique: mockFindUnique } },
}));

import { GET } from "@/app/api/file-request/[token]/route";

function createRequest(token: string) {
  return new NextRequest(`http://localhost:3000/api/file-request/${token}`);
}

describe("app/api/file-request/[token] route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 404 when request data is not found", async () => {
    mockFindUnique.mockResolvedValue(null);

    const response = await GET(createRequest("nonexistent-token"), {
      params: Promise.resolve({ token: "nonexistent-token" }),
    });
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "Not found" });
    expect(mockFindUnique).toHaveBeenCalledWith({
      where: { token: "nonexistent-token" },
    });
  });

  it("returns 410 when request has expired", async () => {
    mockFindUnique.mockResolvedValue({
      title: "Upload Files",
      folderName: "Shared Folder",
      expiresAt: new Date(Date.now() - 1000),
      createdAt: new Date(),
      folderId: "folder1",
    });

    const response = await GET(createRequest("expired-token"));
    expect(response.status).toBe(410);
    await expect(response.json()).resolves.toEqual({ error: "Expired" });
  });

  it("returns request details when valid", async () => {
    const future = Date.now() + 86400000;
    mockFindUnique.mockResolvedValue({
      title: "Upload Files",
      folderName: "Shared Folder",
      expiresAt: new Date(future),
      createdAt: new Date(),
      folderId: "folder1",
    });

    const response = await GET(createRequest("valid-token"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      title: "Upload Files",
      folderName: "Shared Folder",
      expiresAt: future,
    });
  });

  it("returns 500 when the database fails", async () => {
    mockFindUnique.mockRejectedValue(new Error("database down"));

    const response = await GET(createRequest("error-token"));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Internal Server Error",
    });
  });
});
