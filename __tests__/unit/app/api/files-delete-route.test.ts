import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockMoveToTrash,
  mockRemoveIndexedFile,
  mockDeleteLocalFile,
  mockLogActivity,
  mockInvalidateFolderCache,
} = vi.hoisted(() => ({
  mockMoveToTrash: vi.fn(),
  mockRemoveIndexedFile: vi.fn(),
  mockDeleteLocalFile: vi.fn(),
  mockLogActivity: vi.fn(),
  mockInvalidateFolderCache: vi.fn(),
}));

vi.mock("@/lib/api-middleware", () => ({
  createAdminRoute: (handler: (ctx: any) => Promise<Response>) => {
    return async (request: NextRequest) =>
      handler({
        request,
        body: { fileId: "test-file-id" },
        session: { user: { email: "admin@test.com" } },
      });
  },
}));

vi.mock("@/lib/drive", () => ({ moveToTrash: mockMoveToTrash }));
vi.mock("@/lib/search-index", () => ({
  removeIndexedFile: mockRemoveIndexedFile,
}));

vi.mock("@/lib/storage/local", () => ({
  deleteLocalFile: mockDeleteLocalFile,
}));

vi.mock("@/lib/activityLogger", () => ({
  logActivity: mockLogActivity,
}));

vi.mock("@/lib/cache", () => ({
  invalidateFolderCache: mockInvalidateFolderCache,
}));

import { POST } from "@/app/api/files/delete/route";

function makeRequest() {
  return new NextRequest("http://localhost:3000/api/files/delete", {
    method: "POST",
  });
}

describe("app/api/files/delete route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMoveToTrash.mockResolvedValue({
      done: [{ id: "test-file-id", name: "test.txt", parents: ["parent-123"] }],
      failed: [],
    });
  });

  it("moves a Google Drive file to the trash", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.success).toBe(true);
    expect(mockInvalidateFolderCache).toHaveBeenCalledWith("parent-123");
    expect(mockLogActivity).toHaveBeenCalledWith(
      "DELETE",
      expect.objectContaining({
        status: "success",
      }),
    );
  });

  it("drops the file from the search index", async () => {
    await POST(makeRequest());
    expect(mockRemoveIndexedFile).toHaveBeenCalledWith("test-file-id");
  });

  it("returns 500 when Google refuses", async () => {
    mockMoveToTrash.mockResolvedValue({ done: [], failed: ["test-file-id"] });

    const response = await POST(makeRequest());

    expect(response.status).toBe(500);
    expect(mockLogActivity).toHaveBeenCalledWith(
      "DELETE",
      expect.objectContaining({ status: "failure" }),
    );
  });
});
