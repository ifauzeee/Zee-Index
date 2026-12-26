import { expect, it } from "vitest";
import { render } from "@testing-library/react";
import FileTypeIcon from "@/components/file-browser/FileTypeIcon";

const draw = (name: string, isFolder = false) =>
  render(<FileTypeIcon file={{ name, mimeType: "text/plain", isFolder }} />)
    .container;

it.each([
  ["main.py", "PY"],
  ["server.GO", "GO"],
  ["page.test.tsx", "TSX"],
])("labels %s with its language", (name, label) => {
  expect(draw(name).textContent).toBe(label);
});

it.each(["notes.txt", "README.md", "photo.png", "go", "Makefile"])(
  "keeps the type icon for %s",
  (name) => {
    const icon = draw(name);
    expect(icon.textContent).toBe("");
    expect(icon.querySelector("svg")).not.toBeNull();
  },
);

it("does not label a folder named like a source file", () => {
  expect(draw("app.js", true).textContent).toBe("");
});

it("has a color for every language", () => {
  for (const ext of "js ts jsx tsx json py css html sh java c cpp cs go rb php swift kt rs".split(
    " ",
  )) {
    expect(draw(`a.${ext}`).querySelector("rect")).toHaveAttribute("fill");
  }
});
