import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.hoisted(() => {
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});
const push = vi.hoisted(() => vi.fn());

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
// Navigates unless the click was already handled, as the real Link does.
vi.mock("next/link", () => ({
  default: ({
    href,
    onClick,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) push(href);
        event.preventDefault();
      }}
      {...props}
    />
  ),
}));

import type React from "react";
import FileCard from "@/components/file-browser/FileCard";
import type { BrowserFile } from "@/components/file-browser/views/types";

const file = {
  id: "folder-1",
  name: "Folder",
  isFolder: true,
  mimeType: "application/vnd.google-apps.folder",
} as BrowserFile;

it("navigates once when the folder name is clicked", () => {
  const onNavigate = vi.fn();
  render(<FileCard file={file} onNavigate={onNavigate} />);
  fireEvent.click(screen.getByRole("link"));
  expect(onNavigate).toHaveBeenCalledTimes(1);
  expect(push).not.toHaveBeenCalled();
});

it("redraws when only the upload progress changes", () => {
  const upload = (uploadProgress: number): BrowserFile => ({
    ...file,
    isFolder: false,
    mimeType: "application/octet-stream",
    uploadStatus: "uploading",
    uploadProgress,
  });
  const { rerender } = render(<FileCard file={upload(10)} />);
  rerender(<FileCard file={upload(60)} />);
  expect(screen.getByText("60%")).toBeInTheDocument();
});

it("opens a file from its name button", () => {
  const onClick = vi.fn();
  const document = { ...file, isFolder: false, mimeType: "text/plain" };
  render(<FileCard file={document} onClick={onClick} />);
  fireEvent.click(screen.getByRole("button", { name: "Folder" }));
  expect(onClick).toHaveBeenCalledTimes(1);
});

it("passes Shift on so the list can select a range", () => {
  const onClick = vi.fn();
  const document = { ...file, isFolder: false, mimeType: "text/plain" };
  render(<FileCard file={document} onClick={onClick} />);
  fireEvent.click(screen.getByRole("button", { name: "Folder" }), {
    shiftKey: true,
  });
  expect(onClick.mock.calls[0][1].shiftKey).toBe(true);
});

it("opens with Enter when the card itself has focus", () => {
  const onClick = vi.fn();
  const document = { ...file, isFolder: false, mimeType: "text/plain" };
  const { container } = render(<FileCard file={document} onClick={onClick} />);
  const card = container.querySelector<HTMLElement>('[tabindex="0"]')!;
  fireEvent.keyDown(card, { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("button", { name: "Folder" }), {
    key: "Enter",
  });
  expect(onClick).toHaveBeenCalledTimes(1);
});
