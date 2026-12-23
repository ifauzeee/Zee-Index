// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "next-auth";

const { isAppConfigured, store } = vi.hoisted(() => ({
  isAppConfigured: vi.fn(),
  store: new Map<string, unknown>(),
}));
vi.mock("@/lib/config", () => ({ isAppConfigured }));
vi.mock("@/lib/kv", () => ({
  kv: {
    set: async (key: string, value: unknown) => store.set(key, value),
    get: async (key: string) => store.get(key) ?? null,
    del: async (key: string) => store.delete(key),
  },
}));

import {
  hasPersistedSetupConfig,
  isAllowedSetupRequestOrigin,
  savePendingSetup,
  setupAccessError,
  takePendingSetup,
} from "@/lib/setup-session";

const COMPLETE_ENV = `GOOGLE_CLIENT_ID="id"
GOOGLE_CLIENT_SECRET=secret
GOOGLE_REFRESH_TOKEN='refresh'
NEXT_PUBLIC_ROOT_FOLDER_ID=root
`;
const session = (role: string) => ({ user: { role } }) as Session;

beforeEach(() => {
  store.clear();
  vi.stubEnv("SETUP_TOKEN", "the-setup-token-value");
  isAppConfigured.mockResolvedValue(false);
});

describe("setupAccessError", () => {
  it("lets the holder of the setup token in before the app is configured", async () => {
    expect(
      await setupAccessError("", null, "the-setup-token-value"),
    ).toBeNull();
    expect(await setupAccessError("", null, "wrong")).toMatchObject({
      status: 403,
    });
    expect(await setupAccessError("", null, undefined)).toMatchObject({
      status: 403,
    });
  });

  it.each([
    ["running with credentials", true, ""],
    ["waiting for a restart", false, COMPLETE_ENV],
  ])(
    "accepts only admins once the app is %s",
    async (_name, configured, env) => {
      isAppConfigured.mockResolvedValue(configured);

      expect(
        await setupAccessError(env, null, "the-setup-token-value"),
      ).toMatchObject({ status: 403 });
      expect(
        await setupAccessError(env, session("USER"), undefined),
      ).toMatchObject({ status: 403 });
      expect(
        await setupAccessError(env, session("ADMIN"), undefined),
      ).toBeNull();
    },
  );
});

it("treats an empty value in .env as not configured", () => {
  expect(hasPersistedSetupConfig(COMPLETE_ENV)).toBe(true);
  expect(
    hasPersistedSetupConfig(
      COMPLETE_ENV.replace(
        "GOOGLE_CLIENT_SECRET=secret",
        'GOOGLE_CLIENT_SECRET=""',
      ),
    ),
  ).toBe(false);
});

it.each([
  ["https://files.example.com", true],
  ["https://evil.example", false],
  ["https://files.example.com.evil.example", false],
  ["null", false],
  [undefined, false],
])("setup request from origin %s allowed: %s", (origin, allowed) => {
  const headers = new Headers({ "x-forwarded-host": "files.example.com" });
  if (origin) headers.set("origin", origin);

  expect(
    isAllowedSetupRequestOrigin(
      new Request("http://zee-index:3000/api/setup/finish", { headers }),
    ),
  ).toBe(allowed);
});

it("hands out pending setup values once, and only for a known state", async () => {
  const state = await savePendingSetup({ clientSecret: "secret" });

  expect(await takePendingSetup("../other-key")).toBeNull();
  expect(await takePendingSetup(state)).toEqual({ clientSecret: "secret" });
  expect(await takePendingSetup(state)).toBeNull();
});
