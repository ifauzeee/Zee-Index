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
  file: (callback: (file: File) => void) => void;
}

interface FileSystemDirectoryReaderLike {
  readEntries: (callback: (entries: FileSystemEntryLike[]) => void) => void;
}

interface FileSystemDirectoryEntryLike extends FileSystemEntryLike {
  isDirectory: true;
  createReader: () => FileSystemDirectoryReaderLike;
}

async function traverseFileTree(
  item: FileSystemEntryLike,
  path: string = "",
): Promise<FileEntry[]> {
  if (item.isFile) {
    const fileItem = item as FileSystemFileEntryLike;
    return new Promise((resolve) => {
      fileItem.file((file: File) => {
        const fullPath = path + file.name;
        resolve([{ file, path: fullPath }]);
      });
    });
  } else if (item.isDirectory) {
    const directoryItem = item as FileSystemDirectoryEntryLike;
    const dirReader = directoryItem.createReader();
    const entries: FileEntry[] = [];
    const readEntries = async (): Promise<FileEntry[]> => {
      return new Promise((resolve) => {
        dirReader.readEntries(async (results: FileSystemEntryLike[]) => {
          if (results.length === 0) {
            resolve(entries);
          } else {
            const promises = results.map((entry) =>
              traverseFileTree(entry, path + directoryItem.name + "/"),
            );
            const recursiveEntries = await Promise.all(promises);
            entries.push(...recursiveEntries.flat());
            // The recursive call resolves to the same accumulated array.
            resolve(await readEntries());
          }
        });
      });
    };
    return readEntries();
  }
  return [];
}

export async function parseDroppedItems(
  dataTransfer: DataTransfer,
): Promise<FileEntry[]> {
  // The browser empties the item list once the drop event returns, so every
  // entry has to be collected before the first await.
  const entries = Array.from(dataTransfer.items)
    .map((item) => item.webkitGetAsEntry() as FileSystemEntryLike | null)
    .filter((entry) => entry !== null);

  const files: FileEntry[] = [];
  for (const entry of entries) {
    files.push(...(await traverseFileTree(entry)));
  }
  return files;
}
