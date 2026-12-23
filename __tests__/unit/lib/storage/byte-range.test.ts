import { describe, expect, it } from "vitest";
import { isContinuationRange, parseByteRange } from "@/lib/storage/byte-range";
import { pickFreeName } from "@/lib/storage/file-name";
import { isWatermarkTextSupported } from "@/lib/watermark-text";

describe("parseByteRange", () => {
  it.each([
    ["bytes=0-", { start: 0, end: 99 }],
    ["bytes=10-19", { start: 10, end: 19 }],
    ["bytes=90-500", { start: 90, end: 99 }],
    ["bytes=-10", { start: 90, end: 99 }],
    ["bytes=-500", { start: 0, end: 99 }],
    ["bytes=100-", "unsatisfiable"],
    ["bytes=-0", "unsatisfiable"],
    ["bytes=20-10", null],
    ["bytes=0-1,5-6", null],
    ["bytes=-", null],
    [null, null],
  ])("reads %s of 100 bytes", (range, expected) => {
    expect(parseByteRange(range, 100)).toEqual(expected);
  });
});

describe("isContinuationRange", () => {
  it.each([
    [null, false],
    ["bytes=0-", false],
    ["bytes=00-", false],
    ["bytes=-999999", false],
    ["bytes=5-9,0-", false],
    ["bytes=1048576-", true],
    ["bytes=1048576-2097151", true],
  ])("%s", (range, expected) => {
    expect(isContinuationRange(range)).toBe(expected);
  });
});

it("numbers a file name until one is free", async () => {
  const taken = new Set(["a.tar.gz", "a.tar (1).gz", "README"]);
  const free = async (name: string) => !taken.has(name);
  expect(await pickFreeName("a.tar.gz", free)).toBe("a.tar (2).gz");
  expect(await pickFreeName("README", free)).toBe("README (1)");
  expect(await pickFreeName("new.txt", free)).toBe("new.txt");
});

it.each([
  ["CONFIDENTIAL © 2026 – é", true],
  ["", true],
  ["機密", false],
  ["secret 🔒", false],
])("watermark text %s", (text, expected) => {
  expect(isWatermarkTextSupported(text)).toBe(expected);
});
