// @vitest-environment node
import { describe, expect, it } from "vitest";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";

describe("tailwind build", () => {
  it("generates group and peer variants", async () => {
    const result = await postcss([tailwindcss()]).process(
      '@import "tailwindcss";\n@source inline("group-hover:block group-focus-within:underline peer-checked:hidden");',
      { from: undefined },
    );

    expect(result.css).toContain(".group-hover\\:block");
    expect(result.css).toContain(".group-focus-within\\:underline");
    expect(result.css).toContain(".peer-checked\\:hidden");
  });
});
