import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetState, mockDisable } = vi.hoisted(() => ({
  mockGetState: vi.fn(),
  mockDisable: vi.fn(),
}));

vi.mock("@/lib/api-middleware", () => ({
  createAdminRoute: (handler: (ctx: unknown) => Promise<Response>) => () =>
    handler({
      query: { email: "user@example.com" },
      session: { user: { email: "admin@example.com" } },
    }),
}));
vi.mock("@/lib/activityLogger", () => ({ logActivity: vi.fn() }));
vi.mock("@/lib/credentials", () => ({
  getTwoFactorState: mockGetState,
  disableTwoFactor: mockDisable,
}));

import { DELETE } from "@/app/api/admin/user-2fa/route";

const run = DELETE as unknown as () => Promise<Response>;

describe("app/api/admin/user-2fa DELETE", () => {
  beforeEach(() => vi.clearAllMocks());

  it("turns off 2FA for the user", async () => {
    mockGetState.mockResolvedValue({ enabled: true, secret: "s" });
    expect((await run()).status).toBe(200);
    expect(mockDisable).toHaveBeenCalledWith("user@example.com");
  });

  it("answers 404 when 2FA is off", async () => {
    mockGetState.mockResolvedValue({ enabled: false, secret: null });
    expect((await run()).status).toBe(404);
    expect(mockDisable).not.toHaveBeenCalled();
  });
});
