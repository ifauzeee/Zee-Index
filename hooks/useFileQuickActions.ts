import { useAppStore } from "@/lib/store";
import { buildDownloadUrl, triggerDownload } from "@/lib/utils";
import type {
  BrowserFile,
  FileBrowserActionEvent,
} from "@/components/file-browser/views/types";

/** Download and details for file lists outside the folder browser. */
export function useFileQuickActions(shareToken?: string | null) {
  const folderTokens = useAppStore((state) => state.folderTokens);
  const setDetailsFile = useAppStore((state) => state.setDetailsFile);

  return {
    onDownloadClick: (_event: FileBrowserActionEvent, file: BrowserFile) =>
      triggerDownload(
        buildDownloadUrl(file.id, {
          shareToken,
          accessToken: folderTokens[file.parents?.[0] ?? ""],
        }),
      ),
    onDetailsClick: (_event: FileBrowserActionEvent, file: BrowserFile) =>
      setDetailsFile(file),
  };
}
