import { beforeEach, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ReactNode } from "react";
import type { DriveFile } from "@/lib/drive";
import { useFileActions } from "@/hooks/useFileActions";
import { useFileFetching } from "@/hooks/useFileFetching";
import { useAppStore } from "@/lib/store";

// The store persists to localStorage, which this environment lacks.
vi.hoisted(() => {
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
});

const t = (key: string) => key;
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "authenticated", data: {} }),
}));
vi.mock("next-intl", () => ({ useTranslations: () => t }));

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const fetchMock =
  vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const file = { id: "f1", name: "old.txt" } as DriveFile;
const key = ["files", "folder", null, "token"];

beforeEach(() => {
  client = new QueryClient();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAppStore.setState({ toasts: [] });
});

it("shows a rename at once and undoes it when the server refuses", async () => {
  client.setQueryData(key, { pages: [{ files: [file] }], pageParams: [null] });
  const names = () =>
    client
      .getQueryData<{ pages: { files: DriveFile[] }[] }>(key)
      ?.pages[0].files.map((f) => f.name);

  let answer: (response: Response) => void = () => {};
  fetchMock.mockImplementation((url) =>
    url.includes("rename")
      ? new Promise((resolve) => (answer = resolve))
      : Promise.resolve(Response.json([])),
  );
  const { result } = renderHook(() => useFileActions("folder"), { wrapper });
  act(() => result.current.setActionState({ type: "rename", file }));

  let done: Promise<void> | undefined;
  act(() => {
    done = result.current.handleRename("new.txt");
  });
  expect(names()).toEqual(["new.txt"]);

  await act(async () => {
    answer(Response.json({ error: "no" }, { status: 500 }));
    await done;
  });
  expect(names()).toEqual(["old.txt"]);
});

it("moves a file without known parents out of the open folder", async () => {
  fetchMock.mockImplementation(async () => Response.json([]));
  const { result } = renderHook(() => useFileActions("folder"), { wrapper });
  act(() => result.current.setActionState({ type: "move", file }));
  await act(() => result.current.handleMove("target"));

  const move = fetchMock.mock.calls.find(([url]) => url.includes("move"));
  expect(JSON.parse(move?.[1]?.body as string)).toEqual({
    fileId: "f1",
    currentParentId: "folder",
    newParentId: "target",
  });
});

it("skips the server cache once per refresh, not on every poll", async () => {
  fetchMock.mockImplementation(async () => Response.json({ files: [file] }));
  const props = {
    initialFolderId: "folder",
    initialFolderPath: [],
    shareToken: null,
    folderTokens: {},
    addToast: vi.fn(),
    router: {} as AppRouterInstance,
    locale: "en",
  };
  const { result, rerender } = renderHook(
    ({ refreshKey }) => useFileFetching({ ...props, refreshKey }),
    { wrapper, initialProps: { refreshKey: 3 } },
  );
  const listings = () =>
    fetchMock.mock.calls
      .map(([url]) => url)
      .filter((url) => url.includes("/api/files?"))
      .map((url) => url.includes("refresh=true"));
  await waitFor(() => expect(result.current.files).toHaveLength(1));

  rerender({ refreshKey: 4 });
  await waitFor(() => expect(listings()).toEqual([false, true]));
  await waitFor(() => expect(client.isFetching()).toBe(0));

  await act(() => result.current.refetchFiles());
  expect(listings()).toEqual([false, true, false]);
});
