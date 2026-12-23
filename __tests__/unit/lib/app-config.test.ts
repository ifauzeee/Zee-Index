import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindUnique, mockUpsert, mockKvGet, mockKvSet } = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockUpsert: vi.fn(),
  mockKvGet: vi.fn(),
  mockKvSet: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    adminConfig: {
      findUnique: mockFindUnique,
      upsert: mockUpsert,
    },
  },
}));

vi.mock("@/lib/kv", () => ({
  kv: {
    get: mockKvGet,
    set: mockKvSet,
  },
}));

import {
  DEFAULT_APP_CONFIG,
  getAppConfig,
  getPublicAppConfig,
  isHashedLocalStoragePassword,
  sanitizeAdminAppConfig,
  updateAppConfig,
} from "@/lib/app-config";

describe("lib/app-config", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindUnique.mockResolvedValue(null);
    mockUpsert.mockResolvedValue(null);
    mockKvGet.mockResolvedValue(null);
    mockKvSet.mockResolvedValue("OK");
  });

  it("returns normalized defaults when no config is stored", async () => {
    const result = await getAppConfig();

    expect(result).toEqual(DEFAULT_APP_CONFIG);
    expect(mockKvSet).toHaveBeenCalledWith(
      "zee-index:config",
      DEFAULT_APP_CONFIG,
    );
  });

  it("normalizes legacy partial config from the database", async () => {
    mockFindUnique.mockResolvedValueOnce({
      value: JSON.stringify({
        appName: "Custom Name",
        hideAuthor: true,
      }),
    });

    const result = await getAppConfig();

    expect(result).toEqual({
      ...DEFAULT_APP_CONFIG,
      appName: "Custom Name",
      hideAuthor: true,
    });
  });

  it.each(["{not json", '"text"', '{"disableGuestLogin":"yes"}'])(
    "keeps guests out when the stored config is unreadable: %s",
    async (value) => {
      mockFindUnique.mockResolvedValueOnce({ value });

      const result = await getAppConfig();

      expect(result.disableGuestLogin).toBe(true);
      expect(result.localStorageAuthEnabled).toBe(true);
    },
  );

  it("falls back to the database when the KV store is down", async () => {
    mockKvGet.mockRejectedValueOnce(new Error("Connection is closed."));
    mockKvSet.mockRejectedValueOnce(new Error("Connection is closed."));
    mockFindUnique.mockResolvedValueOnce({
      value: JSON.stringify({ disableGuestLogin: true }),
    });

    const result = await getAppConfig();

    expect(result.disableGuestLogin).toBe(true);
  });

  it("merges partial updates instead of overwriting existing config", async () => {
    mockFindUnique.mockResolvedValueOnce({
      value: JSON.stringify({
        ...DEFAULT_APP_CONFIG,
        appName: "Existing Name",
        logoUrl: "https://example.com/logo.png",
      }),
    });

    const result = await updateAppConfig({
      disableGuestLogin: true,
    });

    expect(result).toEqual({
      ...DEFAULT_APP_CONFIG,
      appName: "Existing Name",
      logoUrl: "https://example.com/logo.png",
      disableGuestLogin: true,
    });
    expect(mockUpsert).toHaveBeenCalledWith({
      where: { key: "zee-index:config" },
      update: { value: JSON.stringify(result) },
      create: { key: "zee-index:config", value: JSON.stringify(result) },
    });
    expect(mockKvSet).toHaveBeenLastCalledWith("zee-index:config", result);
  });

  it("returns only public fields from the shared config source", async () => {
    mockKvGet.mockResolvedValueOnce({
      ...DEFAULT_APP_CONFIG,
      hideAuthor: true,
      disableGuestLogin: true,
      appName: "My Drive",
      primaryColor: "#ff0000",
      localStoragePassword: "$2b$10$hashed-secret-value",
    });

    const result = await getPublicAppConfig();

    expect(result).toEqual({
      hideAuthor: true,
      disableGuestLogin: true,
      localStorageAuthEnabled: false,
      appName: "My Drive",
      logoUrl: "",
      faviconUrl: "",
      primaryColor: "#ff0000",
    });
  });

  it("normalizes empty app names back to the default label", async () => {
    mockFindUnique.mockResolvedValueOnce({
      value: JSON.stringify({
        appName: "",
      }),
    });

    const result = await getAppConfig();

    expect(result.appName).toBe(DEFAULT_APP_CONFIG.appName);
  });

  it("hashes local storage passwords before persisting config", async () => {
    const result = await updateAppConfig({
      localStoragePassword: "super-secret-password",
    });

    expect(result.localStoragePassword).not.toBe("super-secret-password");
    expect(isHashedLocalStoragePassword(result.localStoragePassword)).toBe(
      true,
    );
    expect(mockUpsert).toHaveBeenCalledWith({
      where: { key: "zee-index:config" },
      update: { value: JSON.stringify(result) },
      create: { key: "zee-index:config", value: JSON.stringify(result) },
    });
  });

  it("redacts local storage password for admin api responses", () => {
    expect(
      sanitizeAdminAppConfig({
        ...DEFAULT_APP_CONFIG,
        localStoragePassword: "$2b$10$hashed-secret-value",
      }).localStoragePassword,
    ).toBe("");
  });
});
