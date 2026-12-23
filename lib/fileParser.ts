import { logger } from "@/lib/logger";

export interface FileEntry {
  file: File;
  path: string;
}

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}

interface FileSystemFileEntryLike extends FileSystemEntryLike {
  isFile: true;
  file: (
    callback: (file: File) => void,
    onError: (error: unknown) => void,
  ) => void;
}

interface FileSystemDirectoryReaderLike {
  readEntries: (
    callback: (entries: FileSystemEntryLike[]) => void,
    onError: (error: unknown) => void,
  ) => void;
}

interface FileSystemDirectoryEntryLike extends FileSystemEntryLike {
  isDirectory: true;
  createReader: () => FileSystemDirectoryReaderLike;
}

async function readDirectory(
  reader: FileSystemDirectoryReaderLike,
): Promise<FileSystemEntryLike[]> {
  const entries: FileSystemEntryLike[] = [];
  // readEntries returns the listing in batches; an empty one marks the end.
  while (true) {
    const batch = await new Promise<FileSystemEntryLike[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) return entries;
    entries.push(...batch);
  }
}

async function traverseFileTree(
  item: FileSystemEntryLike,
  path: string,
  onUnreadable: (name: string) => void,
): Promise<FileEntry[]> {
  try {
    if (item.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (item as FileSystemFileEntryLike).file(resolve, reject),
      );
      return [{ file, path: path + file.name }];
    }
    if (item.isDirectory) {
      const children = await readDirectory(
        (item as FileSystemDirectoryEntryLike).createReader(),
      );
      const nested = await Promise.all(
        children.map((child) =>
          traverseFileTree(child, `${path}${item.name}/`, onUnreadable),
        ),
      );
      return nested.flat();
    }
  } catch (error) {
    logger.error(
      { err: error, path: path + item.name },
      "[Upload] Skipped an entry the browser could not read",
    );
    onUnreadable(item.name);
  }
  return [];
}

export async function parseDroppedItems(
  dataTransfer: DataTransfer,
  onUnreadable: (name: string) => void,
): Promise<FileEntry[]> {
  // The browser empties the item list once the drop event returns, so every
  // entry has to be collected before the first await.
  const entries = Array.from(dataTransfer.items)
    .map((item) => item.webkitGetAsEntry() as FileSystemEntryLike | null)
    .filter((entry) => entry !== null);

  const files: FileEntry[] = [];
  for (const entry of entries) {
    files.push(...(await traverseFileTree(entry, "", onUnreadable)));
  }
  return files;
}
