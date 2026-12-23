"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Download, Trash2, Copy, FolderInput } from "lucide-react";
import { requiresDriveAuth } from "@/lib/file-location";
import { useAppStore } from "@/lib/store";
import { useUser } from "@/hooks/useUser";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/providers/ModalProvider";
import MoveModal from "@/components/modals/MoveModal";
import { buildDownloadUrl, cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { getErrorMessage } from "@/lib/errors";

export function BulkActionBar() {
  const {
    selectedFiles,
    setSelectedFiles,
    clearSelection,
    addToast,
    triggerRefresh,
    isSidebarOpen,
    currentFolderId,
    sharePolicy,
    shareToken,
    folderTokens,
  } = useAppStore();
  const user = useUser();
  const t = useTranslations("BulkActionBar");
  const { confirm } = useConfirm();
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [mounted, setMounted] = useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const handleDownload = async () => {
    const filesToDownload = selectedFiles.filter(
      (f) => f.mimeType !== "application/vnd.google-apps.folder",
    );

    if (filesToDownload.length === 0) {
      addToast({ message: t("downloadNoFiles"), type: "error" });
      return;
    }

    addToast({
      message: t("downloading", { count: filesToDownload.length }),
      type: "info",
    });

    for (const file of filesToDownload) {
      const a = document.createElement("a");
      a.href = buildDownloadUrl(file.id, {
        shareToken,
        accessToken: folderTokens[file.parents?.[0] ?? currentFolderId ?? ""],
      });
      a.download = file.name || "download";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    addToast({ message: t("downloadStarted"), type: "success" });
    clearSelection();
  };

  const handleDelete = async () => {
    // Only Drive has a trash; other storage deletes at once.
    const allToTrash = selectedFiles.every((file) =>
      requiresDriveAuth(file.id),
    );
    if (
      !(await confirm(
        t(allToTrash ? "deleteConfirm" : "deleteConfirmPermanent", {
          count: selectedFiles.length,
        }),
        {
          title: t("deleteTitle"),
          variant: "destructive",
          confirmText: t("deleteBtn"),
        },
      ))
    )
      return;

    addToast({ message: t("deleting"), type: "info" });
    setIsProcessing(true);

    const failedFiles: typeof selectedFiles = [];
    for (const file of selectedFiles) {
      const deleted = await fetch("/api/files/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: file.id }),
      }).then(
        (response) => response.ok,
        () => false,
      );
      if (!deleted) failedFiles.push(file);
    }

    if (failedFiles.length === 0) {
      clearSelection();
      addToast({ message: t("itemsDeleted"), type: "success" });
    } else {
      // Keep the failed items selected so they can be retried.
      setSelectedFiles(failedFiles);
      addToast({
        message: `${t("deleteFailed")} (${failedFiles.length}/${selectedFiles.length})`,
        type: "error",
      });
    }
    triggerRefresh();
    setIsProcessing(false);
  };

  const handleCopy = async () => {
    addToast({ message: t("copying"), type: "info" });
    setIsProcessing(true);
    let successCount = 0;

    try {
      for (const file of selectedFiles) {
        const response = await fetch("/api/files/copy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileId: file.id }),
        });
        if (response.ok) successCount++;
      }
      triggerRefresh();
      addToast({
        message: t("copiedSuccess", { count: successCount }),
        type: "success",
      });
      if (successCount === selectedFiles.length) {
        clearSelection();
      }
    } catch {
      addToast({ message: t("copyFailed"), type: "error" });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleMoveConfirm = async (newParentId: string) => {
    setIsProcessing(true);
    addToast({ message: t("moving"), type: "info" });

    const currentParentId =
      selectedFiles[0]?.parents?.[0] || currentFolderId || "";

    if (!currentParentId) {
      addToast({
        message: t("moveLocationError"),
        type: "error",
      });
      setIsProcessing(false);
      return;
    }

    try {
      const response = await fetch("/api/files/bulk-move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileIds: selectedFiles.map((f) => f.id),
          currentParentId,
          newParentId,
        }),
      });

      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("moveFailed"));

      addToast({
        message: result.message || t("moveSuccess"),
        type: "success",
      });
      triggerRefresh();
      clearSelection();
      setIsMoveModalOpen(false);
    } catch (error: unknown) {
      addToast({
        message: getErrorMessage(error, t("moveFailed")),
        type: "error",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const isAdmin = user?.role === "ADMIN";

  if (!mounted || selectedFiles.length === 0) return null;

  return (
    <>
      <AnimatePresence>
        <motion.div
          initial={{ y: 100, x: "-50%", opacity: 0 }}
          animate={{ y: 0, x: "-50%", opacity: 1 }}
          exit={{ y: 100, x: "-50%", opacity: 0 }}
          className={cn(
            "fixed bottom-6 left-1/2 z-50 bg-background/80 backdrop-blur-md text-foreground px-6 py-3 rounded-full shadow-2xl flex items-center gap-4 border border-border/50 transition-all duration-300",
            isSidebarOpen && "lg:left-[calc(50%+8rem)]",
          )}
        >
          <div className="flex items-center gap-3 border-r border-background/20 pr-4">
            <span className="font-bold text-sm whitespace-nowrap">
              {t("selected", { count: selectedFiles.length })}
            </span>
            <button
              onClick={clearSelection}
              className="p-1 hover:bg-background/20 rounded-full transition-colors"
            >
              <X size={14} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {isAdmin && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={isProcessing}
                  className="hover:bg-background/20 h-8 px-2 text-xs"
                  onClick={() => setIsMoveModalOpen(true)}
                >
                  <FolderInput size={16} className="mr-2" />
                  {t("move")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={isProcessing}
                  className="hover:bg-background/20 h-8 px-2 text-xs"
                  onClick={handleCopy}
                >
                  <Copy size={16} className="mr-2" />
                  {t("copy")}
                </Button>
              </>
            )}
            {!sharePolicy?.preventDownload && (
              <Button
                size="sm"
                variant="ghost"
                className="hover:bg-background/20 h-8 px-2 text-xs"
                onClick={handleDownload}
              >
                <Download size={16} className="mr-2" />
                {t("download")}
              </Button>
            )}
            {isAdmin && (
              <Button
                size="sm"
                variant="ghost"
                className="hover:bg-background/20 h-8 px-2 text-xs text-red-400 hover:text-red-300"
                onClick={handleDelete}
              >
                <Trash2 size={16} className="mr-2" />
                {t("delete")}
              </Button>
            )}
          </div>
        </motion.div>
      </AnimatePresence>

      {isMoveModalOpen && (
        <MoveModal
          filesToMove={selectedFiles}
          onClose={() => setIsMoveModalOpen(false)}
          onConfirmMove={handleMoveConfirm}
          initialFolderId={selectedFiles[0]?.parents?.[0]}
        />
      )}
    </>
  );
}
