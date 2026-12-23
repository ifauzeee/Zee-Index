import { expect, it } from "vitest";
import { constantTimeEqual } from "@/lib/security";

it.each([
  ["secret", "secret", true],
  ["", "", true],
  ["secret", "secreT", false],
  ["secret", "secret\0", false],
  ["é", "e", false],
])("compares %j with %j", (a, b, expected) => {
  expect(constantTimeEqual(a, b)).toBe(expected);
});
