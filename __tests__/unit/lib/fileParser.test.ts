import { expect, it } from "vitest";
import { parseDroppedItems } from "@/lib/fileParser";

const file = (name: string) => ({
  isFile: true,
  isDirectory: false,
  name,
  file: (cb: (f: File) => void) => cb(new File(["x"], name)),
});

// readEntries hands out one batch per call and an empty one at the end.
const directory = (name: string, ...batches: unknown[][]) => ({
  isFile: false,
  isDirectory: true,
  name,
  createReader: () => {
    const queue = [...batches];
    return {
      readEntries: (cb: (entries: unknown[]) => void) =>
        cb(queue.shift() ?? []),
    };
  },
});

// Like a browser, forget the entries as soon as the drop event has returned.
function drop(...entries: unknown[]): DataTransfer {
  let live = true;
  queueMicrotask(() => (live = false));
  return {
    items: entries.map((entry) => ({
      webkitGetAsEntry: () => (live ? entry : null),
    })),
  } as unknown as DataTransfer;
}

const paths = async (transfer: DataTransfer) =>
  (await parseDroppedItems(transfer)).map((entry) => entry.path);

it("returns each file of a nested folder once, across batches", async () => {
  const tree = directory(
    "root",
    [file("a.txt"), directory("sub", [file("b.txt")], [file("c.txt")])],
    [file("d.txt")],
  );
  expect(await paths(drop(tree))).toEqual([
    "root/a.txt",
    "root/sub/b.txt",
    "root/sub/c.txt",
    "root/d.txt",
  ]);
});

it("keeps every item when several are dropped together", async () => {
  expect(
    await paths(
      drop(file("1.txt"), directory("d", [file("2.txt")]), file("3.txt")),
    ),
  ).toEqual(["1.txt", "d/2.txt", "3.txt"]);
});
