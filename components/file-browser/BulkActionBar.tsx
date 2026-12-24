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
import { bulkMove } from "@/lib/bulk-move";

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
  const tCommon = useTranslations("Common");
  const { confirm } = useConfirm();
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [mounted, setMounted] = useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  // The bar floats over the page; leave room below the last items.
  const isVisible = selectedFiles.length > 0;
  React.useEffect(() => {
    if (!isVisible) return;
    document.body.classList.add("bulk-action-bar-visible");
    return () => document.body.classList.remove("bulk-action-bar-visible");
  }, [isVisible]);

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
    const failedFiles: typeof selectedFiles = [];
    for (const file of selectedFiles) {
      const copied = await fetch("/api/files/copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: file.id }),
      }).then(
        (response) => response.ok,
        () => false,
      );
      if (!copied) failedFiles.push(file);
    }

    if (failedFiles.length === 0) {
      clearSelection();
      addToast({
        message: t("copiedSuccess", { count: selectedFiles.length }),
        type: "success",
      });
    } else {
      // Keep only the failed items selected, so a retry copies nothing twice.
      setSelectedFiles(failedFiles);
      addToast({
        message: `${t("copyFailed")} (${failedFiles.length}/${selectedFiles.length})`,
        type: "error",
      });
    }
    triggerRefresh();
    setIsProcessing(false);
  };

  const handleMoveConfirm = async (newParentId: string) => {
    setIsProcessing(true);
    addToast({ message: t("moving"), type: "info" });

    const { failed, error } = await bulkMove(
      selectedFiles,
      newParentId,
      currentFolderId,
    );
    setIsProcessing(false);

    if (failed > 0) {
      addToast({
        message: `${error ?? t("moveFailed")} (${failed}/${selectedFiles.length})`,
        type: "error",
      });
    } else {
      addToast({ message: t("moveSuccess"), type: "success" });
    }
    if (failed < selectedFiles.length) {
      triggerRefresh();
      clearSelection();
      setIsMoveModalOpen(false);
    }
  };

  const isAdmin = user?.role === "ADMIN";

  if (!mounted || !isVisible) return null;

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
              aria-label={tCommon("close")}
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
