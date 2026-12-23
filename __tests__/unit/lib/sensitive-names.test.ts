import { afterEach, describe, expect, it, vi } from "vitest";
import { isSensitiveName } from "@/lib/sensitive-names";

describe("isSensitiveName", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses the built-in list when nothing is configured", () => {
    vi.stubEnv("SHARE_SENSITIVE_KEYWORDS", "");
    expect(isSensitiveName("Invoice 12.pdf")).toBe(true);
    expect(isSensitiveName("holiday.jpg")).toBe(false);
  });

  it("uses the configured list instead", () => {
    vi.stubEnv("SHARE_SENSITIVE_KEYWORDS", "Payroll, ,contract");
    expect(isSensitiveName("payroll.xlsx")).toBe(true);
    expect(isSensitiveName("Invoice 12.pdf")).toBe(false);
  });

  it("can be turned off", () => {
    vi.stubEnv("SHARE_SENSITIVE_KEYWORDS", "none");
    expect(isSensitiveName("password.txt")).toBe(false);
  });
});
