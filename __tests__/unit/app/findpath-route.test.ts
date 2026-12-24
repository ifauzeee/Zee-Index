import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockFetchMetadata, mockIsRestricted } = vi.hoisted(() => ({
  mockFetchMetadata: vi.fn(),
  mockIsRestricted: vi.fn(),
}));

vi.mock("@/lib/drive/auth", () => ({
  getAccessToken: vi.fn().mockResolvedValue("owner-token"),
}));
vi.mock("@/lib/drive/fetchers", () => ({ fetchMetadata: mockFetchMetadata }));
vi.mock("@/lib/config", () => ({
  getRootFolderId: vi.fn().mockResolvedValue("root-folder"),
}));
vi.mock("@/lib/verified-session", () => ({
  getVerifiedSession: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/viewer-access", () => ({
  getViewerRestriction: async () => mockIsRestricted,
}));

import { GET } from "@/app/[locale]/findpath/route";

const FOLDER = "application/vnd.google-apps.folder";
const SHORTCUT = "application/vnd.google-apps.shortcut";

async function locationFor(query: string) {
  const response = await GET(
    new NextRequest(`http://localhost/en/findpath${query}`),
  );
  return response.headers.get("location");
}

describe("/[locale]/findpath", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsRestricted.mockResolvedValue(false);
    mockFetchMetadata.mockResolvedValue({
      id: "file123",
      name: "My File",
      mimeType: "application/pdf",
      parents: ["parent1"],
    });
  });

  it("redirects a file to its page", async () => {
    expect(await locationFor("?id=file123&view=true")).toBe(
      "http://localhost/folder/parent1/file/file123/my-file?view=true",
    );
    expect(await locationFor("?id=file123%26view%3Dtrue")).toBe(
      "http://localhost/folder/parent1/file/file123/my-file?view=true",
    );
  });

  it("redirects to the configured public origin, not the internal one", async () => {
    vi.stubEnv("NEXTAUTH_URL", "https://www.zee-index.xyz");
    try {
      const response = await GET(
        new NextRequest("http://localhost:26222/id/findpath?id=file123"),
      );
      expect(response.headers.get("location")).toBe(
        "https://www.zee-index.xyz/folder/parent1/file/file123/my-file",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("goes home without an id or for an unknown item", async () => {
    expect(await locationFor("")).toBe("http://localhost/");
    mockFetchMetadata.mockResolvedValue(null);
    expect(await locationFor("?id=nope")).toBe("http://localhost/");
  });

  it("does not reveal the name or parent of a restricted file", async () => {
    mockIsRestricted.mockResolvedValue(true);

    expect(await locationFor("?id=file123")).toBe("http://localhost/");
  });

  it("sends a locked folder to its own page, which asks for the password", async () => {
    mockIsRestricted.mockResolvedValue(true);
    mockFetchMetadata.mockResolvedValue({
      id: "folder1",
      name: "Secret",
      mimeType: FOLDER,
    });

    expect(await locationFor("?id=folder1")).toBe(
      "http://localhost/folder/folder1",
    );
  });

  it("checks both a shortcut and the file it points to", async () => {
    mockFetchMetadata.mockImplementation(async (id: string) =>
      id === "short"
        ? { id, mimeType: SHORTCUT, shortcutDetails: { targetId: "target" } }
        : { id, name: "T", mimeType: "text/plain", parents: ["p"] },
    );

    expect(await locationFor("?id=short")).toBe(
      "http://localhost/folder/p/file/target/t",
    );
    for (const locked of ["short", "target"]) {
      mockIsRestricted.mockImplementation(async (id: string) => id === locked);
      expect(await locationFor("?id=short")).toBe("http://localhost/");
    }
  });
});
