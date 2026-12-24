import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/file-browser/FileItem", () => ({
  default: ({ file }: { file: { name: string } }) => <span>{file.name}</span>,
}));

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);

import GalleryView from "@/components/file-browser/views/GalleryView";
import type { FileBrowserViewProps } from "@/components/file-browser/views/types";

// jsdom lays nothing out, so give every item a height.
Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
  configurable: true,
  get: () => 260,
});

it("only creates the items near the screen", () => {
  const files = Array.from({ length: 500 }, (_, i) => ({
    id: `id-${i}`,
    name: `photo-${i}`,
  }));
  const props = {
    files,
    shareLinks: [],
    selectedFiles: [],
  } as unknown as FileBrowserViewProps;
  render(<GalleryView {...props} />);
  expect(screen.getByText("photo-0")).toBeInTheDocument();
  expect(screen.queryByText("photo-499")).not.toBeInTheDocument();
});
