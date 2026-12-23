import { useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useApiError } from "@/hooks/useApiError";
import type { InfiniteData } from "@tanstack/react-query";
import type { DriveFile } from "@/lib/drive";
import { getErrorMessage } from "@/lib/errors";
import { getParentFolderId } from "@/lib/file-location";
import { useAppStore } from "@/lib/store";

export type ActionState = {
  type: "rename" | "delete" | "share" | "move" | "copy" | "history" | null;
  file: DriveFile | null;
};

export type ContextMenuState = {
  x: number;
  y: number;
  file: DriveFile;
} | null;

import { useQueryClient } from "@tanstack/react-query";
import {
  useFavoritesQuery,
  useToggleFavoriteMutation,
} from "@/hooks/useFavorites";
import {
  usePinnedFoldersQuery,
  usePinnedMutation,
} from "@/hooks/usePinnedFolders";

interface FileListPage {
  files: DriveFile[];
  nextPageToken?: string | null;
}

type FileListQueryData = InfiniteData<FileListPage>;

export function useFileActions(currentFolderId: string) {
  const t = useTranslations("FileActions");
  const apiError = useApiError();
  const queryClient = useQueryClient();
  const { addToast, triggerRefresh } = useAppStore();
  const { data: favoriteFiles = [] } = useFavoritesQuery();
  const toggleFavorite = useToggleFavoriteMutation();
  const { data: pinnedFolders = [] } = usePinnedFoldersQuery();
  const pinnedMutation = usePinnedMutation();
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [actionState, setActionState] = useState<ActionState>({
    type: null,
    file: null,
  });
  const [previewFile, setPreviewFile] = useState<DriveFile | null>(null);
  const [archivePreview, setArchivePreview] = useState<DriveFile | null>(null);

  /**
   * Edits the open folder's cached listing at once, whichever tokens it was
   * loaded with, and returns a function that restores it.
   */
  const updateCachedFiles = (update: (files: DriveFile[]) => DriveFile[]) => {
    const filter = { queryKey: ["files", currentFolderId] };
    const previous = queryClient.getQueriesData<FileListQueryData>(filter);
    queryClient.setQueriesData<FileListQueryData>(filter, (old) =>
      old
        ? {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              files: update(page.files),
            })),
          }
        : old,
    );
    return () =>
      previous.forEach(([key, data]) => queryClient.setQueryData(key, data));
  };

  const handleContextMenu = useCallback(
    (event: { clientX: number; clientY: number }, file: DriveFile) => {
      setContextMenu({ x: event.clientX, y: event.clientY, file });
    },
    [],
  );

  const createSlug = (name: string) =>
    encodeURIComponent(name.replace(/\s+/g, "-").toLowerCase());

  const getSharePath = (file: DriveFile) => {
    if (file.isFolder) return `/folder/${encodeURIComponent(file.id)}`;
    return `/folder/${encodeURIComponent(currentFolderId)}/file/${encodeURIComponent(file.id)}/${createSlug(
      file.name,
    )}`;
  };

  const handleShare = (file: DriveFile | null) => {
    setActionState({ type: "share", file });
  };

  const handleToggleFavorite = () => {
    if (!contextMenu?.file) return;
    const { file } = contextMenu;
    const isCurrentlyFavorite = favoriteFiles.some((f) => f.id === file.id);
    toggleFavorite.mutate({ fileId: file.id, isCurrentlyFavorite });
    setContextMenu(null);
  };

  const handleCopy = async () => {
    if (!contextMenu?.file) {
      setContextMenu(null);
      return;
    }
    const fileToCopy = contextMenu.file;
    setContextMenu(null);
    addToast({
      message: t("copying", { name: fileToCopy.name }),
      type: "info",
    });
    try {
      const response = await fetch("/api/files/copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileId: fileToCopy.id,
          newName: t("copyOf", { name: fileToCopy.name }),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(apiError(result, t("copyFailed")));
      addToast({ message: t("copied"), type: "success" });
      triggerRefresh();
    } catch (error: unknown) {
      addToast({
        message: getErrorMessage(error, t("copyFailed")),
        type: "error",
      });
    }
  };

  const handleRename = async (newName: string) => {
    if (!actionState.file || newName === actionState.file.name) {
      setActionState({ type: null, file: null });
      return;
    }

    const fileToRename = actionState.file;
    const restore = updateCachedFiles((files) =>
      files.map((f: DriveFile) =>
        f.id === fileToRename.id ? { ...f, name: newName } : f,
      ),
    );

    setActionState({ type: null, file: null });

    try {
      const response = await fetch("/api/files/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: fileToRename.id, newName }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(apiError(data, t("renameFailed")));

      addToast({ message: t("renamed"), type: "success" });
      triggerRefresh();
    } catch (error: unknown) {
      restore();
      addToast({
        message: getErrorMessage(error, t("renameFailed")),
        type: "error",
      });
    }
  };

  const handleDelete = async () => {
    if (!actionState.file) return;
    const fileToDelete = actionState.file;
    setActionState({ type: null, file: null });

    const restore = updateCachedFiles((files) =>
      files.filter((f: DriveFile) => f.id !== fileToDelete.id),
    );

    try {
      const response = await fetch("/api/files/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: fileToDelete.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(apiError(data, t("deleteFailed")));

      addToast({ message: t("deleted"), type: "success" });
      triggerRefresh();
    } catch (error: unknown) {
      restore();
      addToast({
        message: getErrorMessage(error, t("deleteFailed")),
        type: "error",
      });
    }
  };

  const handleMove = async (newParentId: string) => {
    if (!actionState.file) return;
    const fileToMove = actionState.file;
    const currentParentId = getParentFolderId(fileToMove) ?? currentFolderId;
    setActionState({ type: null, file: null });

    const restore = updateCachedFiles((files) =>
      files.filter((f: DriveFile) => f.id !== fileToMove.id),
    );

    try {
      const response = await fetch("/api/files/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileId: fileToMove.id,
          currentParentId,
          newParentId,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(apiError(data, t("moveFailed")));

      addToast({ message: t("moved"), type: "success" });
      triggerRefresh();
    } catch (error: unknown) {
      restore();
      addToast({
        message: getErrorMessage(error, t("moveFailed")),
        type: "error",
      });
    }
  };

  const handleArchivePreview = () => {
    if (contextMenu?.file) {
      setArchivePreview(contextMenu.file);
    }
    setContextMenu(null);
  };

  const handleTogglePin = async () => {
    if (!contextMenu?.file) return;
    const { id } = contextMenu.file;
    const isPinned = pinnedFolders.some((f) => f.id === id);

    pinnedMutation.mutate({
      folderId: id,
      action: isPinned ? "remove" : "add",
    });
    setContextMenu(null);
  };

  const isFilePinned = (fileId: string) => {
    return pinnedFolders.some((f) => f.id === fileId);
  };

  return {
    contextMenu,
    setContextMenu,
    actionState,
    setActionState,
    previewFile,
    setPreviewFile,
    archivePreview,
    setArchivePreview,
    handleArchivePreview,
    handleContextMenu,
    getSharePath,
    handleShare,
    handleToggleFavorite,
    handleCopy,
    handleRename,
    handleDelete,
    handleMove,
    handleTogglePin,
    isFilePinned,
  };
}
