import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { counters } = vi.hoisted(() => ({
  counters: new Map<string, number>(),
}));

vi.mock("@/lib/kv", () => ({
  kv: {
    incr: async (key: string) => {
      const next = (counters.get(key) ?? 0) + 1;
      counters.set(key, next);
      return next;
    },
    expire: async () => 1,
  },
}));

import { generate, generateSecret } from "otplib";
import { verifyTotpOnce } from "@/lib/totp";

const SECRET = generateSecret();

// RFC 6238 Appendix B: the ASCII secret "12345678901234567890".
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("verifyTotpOnce", () => {
  beforeEach(() => counters.clear());

  it("accepts a valid code once and rejects its replay", async () => {
    const code = await generate({ secret: SECRET });

    expect(await verifyTotpOnce("user@example.com", code, SECRET)).toBe(true);
    expect(await verifyTotpOnce("user@example.com", code, SECRET)).toBe(false);
  });

  it("tracks use per user", async () => {
    const code = await generate({ secret: SECRET });

    expect(await verifyTotpOnce("a@example.com", code, SECRET)).toBe(true);
    expect(await verifyTotpOnce("B@example.com", code, SECRET)).toBe(true);
    expect(await verifyTotpOnce("b@example.com", code, SECRET)).toBe(false);
  });

  it("rejects a wrong code without spending the step", async () => {
    const code = await generate({ secret: SECRET });
    const wrong = code === "000000" ? "111111" : "000000";

    expect(await verifyTotpOnce("user@example.com", wrong, SECRET)).toBe(false);
    expect(counters.size).toBe(0);
  });
});

describe("verifyTotpOnce against the RFC 6238 test vector", () => {
  beforeEach(() => {
    counters.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("accepts the published code for its own time step", async () => {
    vi.setSystemTime(new Date(59_000));

    expect(await verifyTotpOnce("user@example.com", "287082", RFC_SECRET)).toBe(
      true,
    );
  });

  it("rejects that code once its time step has passed", async () => {
    vi.setSystemTime(new Date(90_000));

    expect(await verifyTotpOnce("user@example.com", "287082", RFC_SECRET)).toBe(
      false,
    );
  });
});
