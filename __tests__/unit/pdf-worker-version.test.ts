// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const manifest = (name: string) =>
  JSON.parse(readFileSync(`node_modules/${name}/package.json`, "utf8"));

// pdf.js refuses a worker of another version, and then no PDF opens.
it("installs the pdf.js version react-pdf was built for", () => {
  expect(manifest("pdfjs-dist").version).toBe(
    manifest("react-pdf").dependencies["pdfjs-dist"],
  );
});
