import { beforeEach, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

// The store persists to localStorage, which this environment lacks.
vi.hoisted(() => {
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
});

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/useUser", () => ({ useUser: () => ({ role: "ADMIN" }) }));
vi.mock("@/components/providers/ModalProvider", () => ({
  useConfirm: () => ({ confirm: async () => true }),
}));
vi.mock("@/components/modals/MoveModal", () => ({ default: () => null }));

import { BulkActionBar } from "@/components/file-browser/BulkActionBar";
import type { DriveFile } from "@/lib/drive";
import { useAppStore } from "@/lib/store";

const files = ["a", "b"].map((id) => ({ id, name: id }) as DriveFile);
const addToast = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ selectedFiles: files, isBulkMode: true, addToast });
});

async function deleteSelection() {
  render(<BulkActionBar />);
  fireEvent.click(screen.getByText(/^delete/));
  await waitFor(() => expect(addToast).toHaveBeenCalledTimes(2));
}

it("reports failures and keeps the failed items selected", async () => {
  global.fetch = vi
    .fn()
    .mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce({ ok: false, status: 500 });

  await deleteSelection();

  expect(addToast).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: "error" }),
  );
  expect(useAppStore.getState().selectedFiles.map((f) => f.id)).toEqual(["b"]);
});

it("reports success only when every item was deleted", async () => {
  global.fetch = vi.fn().mockResolvedValue({ ok: true });

  await deleteSelection();

  expect(addToast).toHaveBeenLastCalledWith({
    message: "itemsDeleted",
    type: "success",
  });
  expect(useAppStore.getState().selectedFiles).toEqual([]);
});

it("reports copies that failed and keeps only those selected", async () => {
  global.fetch = vi
    .fn()
    .mockResolvedValueOnce({ ok: true })
    .mockRejectedValueOnce(new Error("offline"));

  render(<BulkActionBar />);
  fireEvent.click(screen.getByText("copy"));
  await waitFor(() => expect(addToast).toHaveBeenCalledTimes(2));

  expect(addToast).toHaveBeenLastCalledWith({
    message: "copyFailed (1/2)",
    type: "error",
  });
  expect(useAppStore.getState().selectedFiles.map((f) => f.id)).toEqual(["b"]);
});

it("leaves room below the page while the bar is visible", () => {
  render(<BulkActionBar />);
  expect(document.body).toHaveClass("bulk-action-bar-visible");

  act(() => useAppStore.setState({ selectedFiles: [] }));
  expect(document.body).not.toHaveClass("bulk-action-bar-visible");
});
