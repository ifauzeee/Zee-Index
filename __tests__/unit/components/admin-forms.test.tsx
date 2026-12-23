import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { confirm, t, format } = vi.hoisted(() => {
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
  return {
    confirm: vi.fn(async () => true),
    t: (key: string) => key,
    format: { dateTime: () => "" },
  };
});
vi.mock("next-intl", () => ({
  useTranslations: () => t,
  useFormatter: () => format,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ back: vi.fn() }) }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "authenticated", data: {} }),
}));
vi.mock("@/components/providers/ModalProvider", () => ({
  useConfirm: () => ({ confirm }),
}));
vi.mock("@/components/admin/UserPasswordManager", () => ({
  default: () => null,
}));

import AuditDashboard from "@/app/[locale]/admin/audit/page";
import AdminUsersTab from "@/components/admin/AdminUsersTab";
import ManualDrivesManager from "@/components/admin/ManualDrivesManager";
import UserFolderAccessManager from "@/components/admin/UserFolderAccessManager";
import { useAppStore } from "@/lib/store";

const fetchMock =
  vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const failure = () => Response.json({ error: "refused" }, { status: 500 });
/** Reads answer with `data`; every write is refused. */
const refuseWrites = (data: unknown) =>
  fetchMock.mockImplementation(async (_url, init) =>
    init?.method ? failure() : Response.json(data),
  );
const toasts = () =>
  useAppStore.getState().toasts.map((toast) => toast.message);
const show = (node: ReactNode) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {node}
    </QueryClientProvider>,
  );

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAppStore.setState({ toasts: [] });
});
afterEach(cleanup);

it("keeps the typed admin and frees the button when adding fails", async () => {
  refuseWrites([]);
  show(<AdminUsersTab />);
  const input = screen.getByLabelText("addAdmin") as HTMLInputElement;
  const button = screen.getByRole("button", { name: "add" });
  fireEvent.change(input, { target: { value: "new@example.com" } });
  fireEvent.click(button);

  await waitFor(() => expect(toasts()).toEqual(["adminAddFailed"]));
  await waitFor(() => expect(button).toBeEnabled());
  expect(input.value).toBe("new@example.com");
});

it("keeps the drive form when saving fails", async () => {
  refuseWrites([]);
  show(<ManualDrivesManager />);
  const id = screen.getByLabelText("folderId") as HTMLInputElement;
  fireEvent.change(id, { target: { value: "drive-1" } });
  fireEvent.change(screen.getByLabelText("displayName"), {
    target: { value: "Drive" },
  });
  fireEvent.submit(id.form!);

  await waitFor(() => expect(toasts()).toEqual(["addFailed"]));
  expect(id.value).toBe("drive-1");
});

it("says so when a drive cannot be deleted", async () => {
  refuseWrites([{ id: "drive-1", name: "Drive" }]);
  show(<ManualDrivesManager />);
  fireEvent.click(await screen.findByTitle("deleteFromDb"));
  await waitFor(() => expect(toasts()).toEqual(["deleteFailed"]));
});

it("says so when folder access cannot be loaded", async () => {
  fetchMock.mockImplementation(async () => failure());
  show(<UserFolderAccessManager />);
  await waitFor(() => expect(toasts()[0]).toContain("loadError"));
});

it("reports an audit log that could not be cleared and keeps the rows", async () => {
  refuseWrites({
    logs: [
      { type: "UPLOAD", timestamp: 1_700_000_000_000, itemName: "report.pdf" },
    ],
  });
  show(<AuditDashboard />);
  await screen.findByText("report.pdf");
  fireEvent.click(screen.getByRole("button", { name: "clearLogs" }));
  await waitFor(() => expect(toasts()).toEqual(["clearFailed"]));
  expect(confirm).toHaveBeenCalled();
  screen.getByText("report.pdf");
});

it("reports an audit log that could not be loaded", async () => {
  fetchMock.mockImplementation(async () => failure());
  show(<AuditDashboard />);
  await waitFor(() => expect(toasts()).toEqual(["loadFailed"]));
});
