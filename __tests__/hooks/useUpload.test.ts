import { beforeEach, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type React from "react";
import { useAppStore } from "@/lib/store";
import { useUpload } from "@/hooks/useUpload";

// The store persists to localStorage, which this environment lacks.
vi.hoisted(() => {
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
});

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

const fetchMock =
  vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const triggerRefresh = vi.fn();

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

const file = (name: string, path = name, content = "x") => {
  const f = new File([content], name);
  Object.defineProperty(f, "webkitRelativePath", { value: path });
  return f;
};

function upload(...files: File[]) {
  const { result } = renderHook(() =>
    useUpload({ currentFolderId: "root", isAdmin: true, triggerRefresh }),
  );
  act(() =>
    result.current.handleFileSelect({
      // A FileList is array-like, not an array.
      target: { files: { ...files, length: files.length }, value: "" },
    } as unknown as React.ChangeEvent<HTMLInputElement>),
  );
}

const rows = () => Object.values(useAppStore.getState().uploads);
const callsTo = (part: string) =>
  fetchMock.mock.calls.filter(([url]) => url.includes(part));

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ uploads: {}, toasts: [] });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (url, init) => {
    if (url.includes("/folder/create")) {
      const { folderName, parentId } = JSON.parse(init.body as string);
      return json({ id: `${parentId}/${folderName}` });
    }
    if (url.includes("type=init")) return json({ uploadUrl: "u" });
    return json({ status: "completed" });
  });
});

it("creates each folder once when its files upload in parallel", async () => {
  upload(
    file("1.txt", "a/b/1.txt"),
    file("2.txt", "a/b/2.txt"),
    file("3.txt", "a/3.txt"),
  );
  await waitFor(() =>
    expect(rows().map((r) => r.status)).toEqual(Array(3).fill("success")),
  );
  expect(callsTo("/folder/create")).toHaveLength(2);
  expect(
    rows()
      .map((r) => r.parentId)
      .sort(),
  ).toEqual(["root/a", "root/a/b", "root/a/b"]);
});

it("reports files whose folder could not be created", async () => {
  fetchMock.mockImplementation(async () => json({}, 500));
  upload(file("1.txt", "a/1.txt"));
  await waitFor(() => expect(rows()).toHaveLength(1));
  expect(rows()[0]).toMatchObject({
    status: "error",
    error: "folderCreationFailed",
  });
  expect(useAppStore.getState().toasts).toHaveLength(1);
});

it("rejects an empty file instead of leaving it uploading", async () => {
  upload(file("empty.txt", "empty.txt", ""));
  await waitFor(() =>
    expect(rows()[0]).toMatchObject({ status: "error", error: "emptyFile" }),
  );
  expect(fetchMock).not.toHaveBeenCalled();
});

it("fails when the server never confirms the last chunk", async () => {
  fetchMock.mockImplementation(async () =>
    json({ uploadUrl: "u", status: "partial" }),
  );
  upload(file("1.txt"));
  await waitFor(() =>
    expect(rows()[0]).toMatchObject({ status: "error", error: "chunkFailed" }),
  );
});

it("tracks files that share a name separately, and cancels only one", async () => {
  fetchMock.mockImplementation(
    (url, init) =>
      new Promise((resolve, reject) => {
        if (url.includes("/folder/create")) return resolve(json({ id: "f" }));
        init.signal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      }),
  );
  upload(file("same.txt", "same.txt"), file("same.txt", "a/same.txt"));
  await waitFor(() => expect(rows()).toHaveLength(2));

  const [first, second] = rows();
  const requests = fetchMock.mock.calls.length;
  act(() => first.cancel());
  await waitFor(() => expect(rows()).toEqual([second]));
  expect(fetchMock).toHaveBeenCalledTimes(requests);
  expect(useAppStore.getState().toasts).toHaveLength(0);
});
