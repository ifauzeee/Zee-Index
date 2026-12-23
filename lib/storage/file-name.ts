import path from "path";

/** `report.pdf`, `report (1).pdf`, `report (2).pdf`, ... */
export function numberedName(fileName: string, n: number): string {
  if (n === 0) return fileName;
  const { name, ext } = path.posix.parse(fileName);
  return `${name} (${n})${ext}`;
}

const MAX_NAME_ATTEMPTS = 1000;

/** The first numbered name `take` accepts, so an upload never replaces a file. */
export async function pickFreeName(
  fileName: string,
  take: (candidate: string) => Promise<boolean>,
): Promise<string> {
  for (let n = 0; n < MAX_NAME_ATTEMPTS; n++) {
    const candidate = numberedName(fileName, n);
    if (await take(candidate)) return candidate;
  }
  throw new Error("No free file name left.");
}
