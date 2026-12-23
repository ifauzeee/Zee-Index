import { useState, useCallback, useRef } from "react";
import { useAppStore } from "@/lib/store";
import { parseDroppedItems, FileEntry } from "@/lib/fileParser";
import { useTranslations } from "next-intl";
import { logger } from "@/lib/logger";

interface UseUploadProps {
  currentFolderId: string;
  isAdmin: boolean;
  triggerRefresh: () => void;
}

const CHUNK_SIZE = 2 * 1024 * 1024;
const MAX_CONCURRENT_UPLOADS = 3;
const MAX_RETRIES = 3;

const retryFetch = async (
  url: string,
  options: RequestInit,
  retries = MAX_RETRIES,
): Promise<Response> => {
  try {
    const res = await fetch(url, options);
    if (!res.ok && retries > 0 && res.status >= 500) {
      throw new Error(`Server error: ${res.status}`);
    }
    return res;
  } catch (err) {
    if (retries > 0 && !options.signal?.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return retryFetch(url, options, retries - 1);
    }
    throw err;
  }
};

let uploadCount = 0;

export function useUpload({
  currentFolderId,
  isAdmin,
  triggerRefresh,
}: UseUploadProps) {
  const { uploads, setUpload, removeUpload, addToast } = useAppStore();
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const activeUploadsCount = useRef(0);
  const uploadQueue = useRef<(() => Promise<void>)[]>([]);
  const t = useTranslations("UploadModal");

  const processNextInQueue = useCallback(async () => {
    if (
      uploadQueue.current.length === 0 ||
      activeUploadsCount.current >= MAX_CONCURRENT_UPLOADS
    )
      return;

    const nextTask = uploadQueue.current.shift();
    if (nextTask) {
      activeUploadsCount.current++;
      try {
        await nextTask();
      } finally {
        activeUploadsCount.current--;
        processNextInQueue();
      }
    }
  }, []);

  const addToQueue = useCallback(
    (task: () => Promise<void>) => {
      uploadQueue.current.push(task);
      processNextInQueue();
    },
    [processNextInQueue],
  );

  // `folders` belongs to one batch and holds promises, so parallel uploads
  // into the same folder share a single create call.
  const ensureFolder = useCallback(
    (
      parts: string[],
      rootId: string,
      folders: Map<string, Promise<string>>,
    ): Promise<string> => {
      if (parts.length === 0) return Promise.resolve(rootId);
      const key = parts.join("/");
      const known = folders.get(key);
      if (known) return known;

      const create = async () => {
        const parentId = await ensureFolder(
          parts.slice(0, -1),
          rootId,
          folders,
        );
        const folderName = parts[parts.length - 1];
        try {
          const response = await fetch("/api/folder/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ folderName, parentId }),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const data: { id: string } = await response.json();
          return data.id;
        } catch (error) {
          logger.error(
            { err: error, folderName },
            "[Upload] Failed to create folder",
          );
          throw new Error(t("folderCreationFailed"));
        }
      };
      const folder = create();
      folders.set(key, folder);
      return folder;
    },
    [t],
  );

  const uploadFile = useCallback(
    async (
      { file, path }: FileEntry,
      rootId: string,
      folders: Map<string, Promise<string>>,
    ) => {
      const controller = new AbortController();
      const { signal } = controller;
      const upload = {
        id: `upload-${++uploadCount}`,
        name: file.name,
        parentId: rootId,
        cancel: () => controller.abort(),
      };

      try {
        // Drive and local storage finish an upload on its last byte, so there
        // is no request that could complete a file without any.
        if (file.size === 0) throw new Error(t("emptyFile"));

        upload.parentId = await ensureFolder(
          path.split("/").filter(Boolean).slice(0, -1),
          rootId,
          folders,
        );
        setUpload({ ...upload, progress: 0, status: "uploading" });

        const initRes = await retryFetch("/api/files/upload?type=init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: file.name,
            mimeType: file.type || "application/octet-stream",
            parentId: upload.parentId,
            size: file.size,
          }),
          signal,
        });

        if (!initRes.ok) throw new Error(t("initFailed"));
        const { uploadUrl } = await initRes.json();

        for (let start = 0; start < file.size; start += CHUNK_SIZE) {
          const end = Math.min(start + CHUNK_SIZE, file.size);
          const chunkRes = await retryFetch(
            `/api/files/upload?type=chunk&uploadUrl=${encodeURIComponent(
              uploadUrl,
            )}&parentId=${encodeURIComponent(upload.parentId)}`,
            {
              method: "POST",
              headers: {
                "Content-Range": `bytes ${start}-${end - 1}/${file.size}`,
                "Content-Type": "application/octet-stream",
              },
              body: file.slice(start, end),
              signal,
            },
          );

          if (!chunkRes.ok) throw new Error(t("chunkFailed"));
          const chunkData = await chunkRes.json();

          if (chunkData.status === "completed") {
            setUpload({ ...upload, progress: 100, status: "success" });
            triggerRefresh();
            setTimeout(() => removeUpload(upload.id), 5000);
            return;
          }
          setUpload({
            ...upload,
            progress: Math.round((end / file.size) * 100),
            status: "uploading",
          });
        }
        // Every byte was sent, yet the server never confirmed the file.
        throw new Error(t("chunkFailed"));
      } catch (error: unknown) {
        if (signal.aborted) {
          removeUpload(upload.id);
          return;
        }
        logger.error({ err: error, path }, "[Upload] Upload failed");
        setUpload({
          ...upload,
          progress: 0,
          status: "error",
          error: error instanceof Error ? error.message : undefined,
        });
        addToast({
          message: t("uploadError", { fileName: file.name }),
          type: "error",
        });
      }
    },
    [setUpload, removeUpload, addToast, ensureFolder, t, triggerRefresh],
  );

  const processUploadQueue = useCallback(
    async (items: FileList | FileEntry[]) => {
      if (!currentFolderId) {
        addToast({
          message: t("destNotFound"),
          type: "error",
        });
        return;
      }
      if (!isAdmin) {
        addToast({
          message: t("accessDenied"),
          type: "error",
        });
        return;
      }

      const folders = new Map<string, Promise<string>>();
      const fileList = Array.isArray(items)
        ? items
        : Array.from(items).map((f) => ({
            file: f,
            path: f.webkitRelativePath || f.name,
          }));

      for (const entry of fileList) {
        addToQueue(() => uploadFile(entry, currentFolderId, folders));
      }
    },
    [currentFolderId, isAdmin, addToast, uploadFile, addToQueue, t],
  );

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processUploadQueue(e.target.files);
      e.target.value = "";
      setIsUploadModalOpen(false);
    }
  };

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (isAdmin) setIsDragging(true);
    },
    [isAdmin],
  );

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDropUpload = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);

      if (isAdmin && e.dataTransfer) {
        const entries = await parseDroppedItems(e.dataTransfer, (fileName) =>
          addToast({
            message: t("uploadError", { fileName }),
            type: "error",
          }),
        );
        if (entries.length > 0) {
          processUploadQueue(entries);
        }
      }
    },
    [isAdmin, processUploadQueue, addToast, t],
  );

  return {
    uploads,
    isUploadModalOpen,
    isDragging,
    setIsUploadModalOpen,
    handleDragOver,
    handleDragLeave,
    handleDropUpload,
    handleFileSelect,
    droppedFiles: null,
  };
}
