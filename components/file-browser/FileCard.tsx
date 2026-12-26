import React, { useEffect, useState, memo, useCallback } from "react";
import { motion, Variants } from "framer-motion";
import Image from "next/image";
import Link from "next/link";
import { Folder, MoreVertical, Loader2 } from "lucide-react";
import { formatBytes, cn } from "@/lib/utils";
import type { DriveFile } from "@/lib/drive";
import FileTypeIcon from "@/components/file-browser/FileTypeIcon";
import { useAppStore } from "@/lib/store";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTranslations } from "next-intl";
import type {
  BrowserFile,
  FileBrowserActionEvent,
} from "@/components/file-browser/views/types";

interface FileCardProps {
  file: BrowserFile;
  onNavigate?: (folderId: string) => void;
  onClick?: (file: BrowserFile, e: FileBrowserActionEvent) => void;
  onContextMenu?: (
    event: { clientX: number; clientY: number },
    file: BrowserFile,
  ) => void;
  onShare?: (e: FileBrowserActionEvent, file: BrowserFile) => void;
  onDetails?: (e: FileBrowserActionEvent, file: BrowserFile) => void;
  onDownload?: (e: FileBrowserActionEvent, file: BrowserFile) => void;
  thumbnailSrc?: string;
  onMouseEnter?: () => void;
  isNavigating?: boolean;
  isAdmin?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onFileDrop?: (e: React.DragEvent, targetFolder: DriveFile) => void;
}

function FileCardInner({
  file,
  onNavigate,
  onClick,
  onContextMenu,
  onShare,
  onDetails,
  onDownload,
  thumbnailSrc,
  onMouseEnter,
  isNavigating,
  isAdmin,
  onDragStart,
  onFileDrop,
}: FileCardProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setIsDesktop(window.matchMedia("(pointer: fine)").matches);
  }, []);
  const t = useTranslations("FileCard");
  const isFolder = file.mimeType === "application/vnd.google-apps.folder";

  const isBulkMode = useAppStore((state) => state.isBulkMode);
  const toggleSelection = useAppStore((state) => state.toggleSelection);
  const setBulkMode = useAppStore((state) => state.setBulkMode);
  const sharePolicy = useAppStore((state) => state.sharePolicy);
  const isSelected = useAppStore((state) =>
    state.selectedFiles.some((f) => f.id === file.id),
  );

  const open = useCallback(
    (e: React.MouseEvent | React.KeyboardEvent) => {
      // The list owns selection, so a Shift range works like in list view.
      if (isBulkMode || e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        if (onClick) {
          onClick(file, e);
          return;
        }
        toggleSelection(file);
        if (!isBulkMode) setBulkMode(true);
        return;
      }

      if (isFolder && onNavigate) {
        e.preventDefault();
        onNavigate(file.id);
      } else if (onClick) {
        onClick(file, e);
      }
    },
    [
      file,
      isBulkMode,
      isFolder,
      onNavigate,
      onClick,
      toggleSelection,
      setBulkMode,
    ],
  );

  const handleClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest("button") || target.closest("input")) return;
    open(e);
  };

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (!onContextMenu) return;
      e.preventDefault();
      e.stopPropagation();
      onContextMenu({ clientX: e.clientX, clientY: e.clientY }, file);
    },
    [file, onContextMenu],
  );

  const displayThumbnail = thumbnailSrc && !isFolder && !imageError;
  const isUploading = file.uploadStatus === "uploading";
  const createActionEvent = (
    event: React.MouseEvent,
  ): FileBrowserActionEvent => ({
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => event.stopPropagation(),
    shiftKey: event.shiftKey,
  });

  const handleDragOver = (e: React.DragEvent) => {
    if (isFolder && isAdmin && !isUploading) {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(true);
      e.dataTransfer.dropEffect = "move";
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (isFolder && isAdmin && !isUploading && onFileDrop) {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);
      onFileDrop(e, file);
    }
  };

  const cardVariants: Variants = {
    hidden: { opacity: 0, scale: 0.95 },
    visible: {
      opacity: 1,
      scale: 1,
      transition: { duration: 0.2, ease: "easeOut" },
    },
    hover: {
      scale: 1.05,
      y: -5,
      transition: { duration: 0.2, ease: "easeInOut" },
    },
    tap: { scale: 0.98, transition: { duration: 0.1 } },
  };

  return (
    <motion.div
      variants={cardVariants}
      initial="hidden"
      animate="visible"
      whileHover={!isUploading && isDesktop ? "hover" : undefined}
      whileTap={!isUploading ? "tap" : undefined}
      className={cn(
        "group relative border rounded-lg transition-all bg-card p-3 flex flex-col gap-3 h-[200px] cursor-pointer select-none",
        isSelected
          ? "border-primary bg-primary/5 shadow-md ring-1 ring-primary"
          : "hover:shadow-xl hover:border-primary/30",
        isDragOver &&
          "ring-4 ring-primary/30 bg-primary/20 scale-[1.1] z-50 shadow-2xl border-primary",
      )}
      onClick={handleClick}
      onKeyDown={(e) => {
        // Keys pressed on the buttons inside belong to those buttons.
        if (isUploading || e.target !== e.currentTarget) return;
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        open(e);
      }}
      role="button"
      tabIndex={0}
      onContextMenu={handleContextMenu}
      onMouseEnter={onMouseEnter}
      draggable={isAdmin && !isUploading && isDesktop}
      onDragStartCapture={onDragStart}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div
        className="absolute top-3 left-3 z-20 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity data-[selected=true]:opacity-100"
        data-selected={isSelected}
        onClick={(e) => {
          e.stopPropagation();
          if (e.shiftKey && onClick) {
            onClick(file, e);
            return;
          }
          toggleSelection(file);
          if (!isBulkMode) setBulkMode(true);
        }}
      >
        <input
          type="checkbox"
          checked={isSelected}
          readOnly
          aria-label={file.name}
          className="w-5 h-5 accent-primary rounded cursor-pointer"
        />
      </div>

      <div className="flex-1 w-full bg-muted/20 rounded flex items-center justify-center overflow-hidden relative">
        {isNavigating ? (
          <div className="flex flex-col items-center justify-center gap-2 text-primary">
            <Loader2 className="w-12 h-12 animate-spin" />
          </div>
        ) : isUploading ? (
          <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <div className="w-12 h-12 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span className="text-xs">{file.uploadProgress || 0}%</span>
          </div>
        ) : displayThumbnail ? (
          <Image
            src={thumbnailSrc}
            alt={file.name}
            fill
            className="object-cover transition-transform group-hover:scale-105"
            unoptimized
            onError={() => setImageError(true)}
          />
        ) : isFolder ? (
          <Folder className="w-16 h-16 text-blue-500/80" />
        ) : (
          <FileTypeIcon
            file={file}
            className="w-16 h-16 text-muted-foreground"
          />
        )}
      </div>

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-sm truncate" title={file.name}>
            {isFolder ? (
              <Link
                href={`/folder/${encodeURIComponent(file.id)}`}
                className="hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  // Let the browser handle "open in new tab" clicks.
                  if (!onNavigate || e.ctrlKey || e.metaKey || e.shiftKey)
                    return;
                  e.preventDefault();
                  onNavigate(file.id);
                }}
              >
                {file.name}
              </Link>
            ) : (
              <button
                type="button"
                onClick={open}
                className="max-w-full truncate text-left align-bottom hover:underline"
              >
                {file.name}
              </button>
            )}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {isFolder ? t("folder") : formatBytes(parseInt(file.size || "0"))}
          </p>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 transition-opacity"
            onClick={(e) => e.stopPropagation()}
            aria-label={t("moreOptions")}
          >
            <MoreVertical className="w-4 h-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            {onDetails && (
              <DropdownMenuItem
                onClick={(event) => onDetails(createActionEvent(event), file)}
              >
                {t("info")}
              </DropdownMenuItem>
            )}
            {onDownload && !isFolder && !sharePolicy?.preventDownload && (
              <DropdownMenuItem
                onClick={(event) => onDownload(createActionEvent(event), file)}
              >
                {t("download")}
              </DropdownMenuItem>
            )}
            {onShare && (
              <DropdownMenuItem
                onClick={(event) => onShare(createActionEvent(event), file)}
              >
                {t("share")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </motion.div>
  );
}

export default memo(FileCardInner);
