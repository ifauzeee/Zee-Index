import { describe, expect, it } from "vitest";

import { clampOgTitle } from "@/lib/og-title";

describe("clampOgTitle", () => {
  it("returns the default for missing titles", () => {
    expect(clampOgTitle(null)).toBe("Zee Index");
    expect(clampOgTitle("")).toBe("Zee Index");
  });

  it("passes through titles within the limit", () => {
    expect(clampOgTitle("Short title")).toBe("Short title");
  });

  it("truncates oversized titles to 120 characters", () => {
    const longTitle = "a".repeat(500);
    const result = clampOgTitle(longTitle);
    expect(result).toHaveLength(120);
    expect(result).toBe("a".repeat(120));
  });

  it("does not split a surrogate pair at the boundary", () => {
    const result = clampOgTitle(`${"a".repeat(119)}😀tail`);
    expect(Array.from(result)).toHaveLength(120);
    expect(result.endsWith("😀")).toBe(true);
  });
});
