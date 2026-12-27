import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/messages/en.json";
import FileBrowser from "@/components/file-browser/FileBrowser";
import { useAppStore } from "@/lib/store";
import type { DriveFile } from "@/lib/drive";

const router = vi.hoisted(() => {
  // The store persists to localStorage, which this environment lacks.
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  return { push: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
});
const searchParams = vi.hoisted(() => new URLSearchParams());
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/en/folder/root",
  useSearchParams: () => searchParams,
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "authenticated" }),
}));
vi.mock("@/app/actions/favorites", () => ({
  getFavorites: async () => [],
  addFavorite: vi.fn(),
  removeFavorite: vi.fn(),
}));

const folderType = "application/vnd.google-apps.folder";
const files = [
  { id: "folder", name: "Folder", mimeType: folderType, isFolder: true },
  { id: "file", name: "note.txt", mimeType: "text/plain", isFolder: false },
] as DriveFile[];

/** Keys go to whatever has focus, as in a browser. */
const press = (...keys: string[]) =>
  keys.forEach((key) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key }),
  );
const selected = () => useAppStore.getState().selectedFiles.map((f) => f.id);

beforeEach(async () => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: RequestInfo | URL) =>
      Response.json(
        String(url).includes("/api/auth/me")
          ? { user: { id: "u", role: "ADMIN" } }
          : String(url).includes("/api/files")
            ? { files, nextPageToken: null }
            : [],
      ),
    ),
  );
  useAppStore.getState().setBulkMode(false);

  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <QueryClientProvider client={new QueryClient()}>
        <FileBrowser
          initialFolderId="root"
          initialFolderPath={[{ id: "root", name: "Root" }]}
          initialFiles={files}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  await screen.findByRole("button", { name: "Select Multiple Files" });
});

it("previews the highlighted file with Space and closes it with Space or Escape", async () => {
  for (const close of [" ", "Escape"]) {
    press("Home", "ArrowDown", " ");
    const dialog = await screen.findByRole("dialog", { name: "note.txt" });
    expect(dialog).toHaveFocus();

    // The list behind the preview must not react.
    press("ArrowUp", "Enter");
    expect(router.push).not.toHaveBeenCalled();

    press(close);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
});

it("selects the highlighted item with Space in bulk mode", () => {
  const bulkButton = screen.getByRole("button", {
    name: "Select Multiple Files",
  });
  bulkButton.focus();
  fireEvent.click(bulkButton);

  press("ArrowDown", " ", "ArrowDown", " ");
  expect(selected()).toEqual(["folder", "file"]);

  press(" ");
  expect(selected()).toEqual(["folder"]);
  expect(screen.queryByRole("dialog")).toBeNull();
});
