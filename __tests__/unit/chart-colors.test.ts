import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Theme variables hold bare HSL numbers. Without hsl() the color is invalid
// and the browser paints the chart black.
it("wraps theme variables in hsl() in every chart", () => {
  const bare = readdirSync("components/charts").flatMap((file) =>
    (
      readFileSync(`components/charts/${file}`, "utf8").match(
        /(?<!hsl\()var\(--[\w-]+\)/g,
      ) ?? []
    ).map((color) => `${file}: ${color}`),
  );
  expect(bare).toEqual([]);
});
