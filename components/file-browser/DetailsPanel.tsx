"use client";

import React, { useState, useEffect, useRef, memo, useCallback } from "react";
import { motion, PanInfo, useAnimation, Variants } from "framer-motion";
import {
  X,
  ExternalLink,
  Download,
  Link as LinkIcon,
  Calendar,
  HardDrive,
  FileType,
  User,
  Hash,
  Clock,
  Maximize2,
  Edit3,
  History,
  FileBox,
} from "lucide-react";
import type { DriveFile } from "@/lib/drive";
import {
  buildDownloadUrl,
  formatBytes,
  formatDuration,
  getGoogleEditorLink,
  getGoogleDriveLink,
  cn,
} from "@/lib/utils";
import { useTranslations, useLocale } from "next-intl";
import { useAppStore } from "@/lib/store";
import { fetchFolderPathApi } from "@/hooks/useFileFetching";
import { useUser } from "@/hooks/useUser";
import { usePublicConfig } from "@/hooks/useConfig";
import { useScrollLock } from "@/hooks/useScrollLock";
import {
  QuickStat,
  DetailRow,
  contentVariants,
  itemVariants,
} from "./details/DetailComponents";
import FilePreview from "./details/FilePreview";
import { logger } from "@/lib/logger";

interface DetailsPanelProps {
  file: DriveFile;
  onClose: () => void;
}

interface FolderPathItem {
  id: string;
  name: string;
}

const panelVariants: Variants = {
  hidden: (isMobile: boolean) => ({
    x: isMobile ? 0 : "100%",
    y: isMobile ? "100%" : 0,
    opacity: 0,
  }),
  visible: {
    x: 0,
    y: 0,
    opacity: 1,
    transition: {
      type: "spring",
      damping: 40,
      stiffness: 400,
      mass: 0.8,
    },
  },
  exit: (isMobile: boolean) => ({
    x: isMobile ? 0 : "100%",
    y: isMobile ? "100%" : 0,
    opacity: 0,
    transition: {
      type: "spring",
      damping: 40,
      stiffness: 400,
      mass: 0.8,
    },
  }),
};

function DetailsPanelInner({ file, onClose }: DetailsPanelProps) {
  const t = useTranslations("DetailsPanel");
  const tCommon = useTranslations("Common");
  const locale = useLocale();
  const metadata = file.imageMediaMetadata || file.videoMediaMetadata;
  const durationMillis = file.videoMediaMetadata?.durationMillis
    ? parseInt(file.videoMediaMetadata.durationMillis, 10)
    : undefined;

  const { addToast, sharePolicy, shareToken, folderTokens } = useAppStore();
  const user = useUser();
  const { hideAuthor } = usePublicConfig();

  const [isMobile, setIsMobile] = useState(false);
  const controls = useAnimation();
  const headerRef = useRef<HTMLDivElement>(null);

  const isAdmin = user?.role === "ADMIN";
  const canShowAuthor = isAdmin || !hideAuthor;

  const editorLink = getGoogleEditorLink(file.id, file.mimeType);
  const driveViewerLink = getGoogleDriveLink(file.id);

  useScrollLock(true);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 1024);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, [file.id]);

  const [pathString, setPathString] = useState<string>("/");
  const [pathLoading, setPathLoading] = useState(false);

  useEffect(() => {
    const fetchPath = async () => {
      if (!file.parents || file.parents.length === 0) {
        setPathString(t("root"));
        return;
      }

      setPathLoading(true);
      try {
        const parentId = file.parents[0];
        const data: FolderPathItem[] = await fetchFolderPathApi(
          parentId,
          shareToken,
          locale,
        );
        const path = data.map((pathItem) => pathItem.name).join(" / ");
        setPathString(path || t("root"));
      } catch (error) {
        logger.error({ err: error }, "[DetailsPanel] Failed to fetch path");
        setPathString(t("error"));
      } finally {
        setPathLoading(false);
      }
    };
    fetchPath();
  }, [file.id, file.parents, t, locale, shareToken]);

  const handleCopyLink = useCallback(() => {
    const url = buildDownloadUrl(file.id, { shareToken });
    navigator.clipboard.writeText(`${window.location.origin}${url}`);
    addToast({ message: t("linkDownloadCopied"), type: "success" });
  }, [file.id, shareToken, addToast, t]);

  const onDragEnd = async (
    event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo,
  ) => {
    const threshold = 100;
    const velocity = 300;

    if (isMobile) {
      if (info.offset.y > threshold || info.velocity.y > velocity) {
        onClose();
      } else {
        controls.start({ y: 0 });
      }
    } else {
      if (info.offset.x > threshold || info.velocity.x > velocity) {
        onClose();
      } else {
        controls.start({ x: 0 });
      }
    }
  };

  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 bg-black/60 z-[60] lg:z-40"
        onClick={onClose}
      />

      <motion.div
        custom={isMobile}
        variants={panelVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        drag={isMobile ? "y" : false}
        dragConstraints={isMobile ? { top: 0 } : undefined}
        dragElastic={0.1}
        onDragEnd={onDragEnd}
        className={cn(
          "fixed z-[61] lg:z-50 bg-background border-border shadow-xl flex flex-col",
          "bottom-0 left-0 right-0 w-full h-[90vh] rounded-t-[2rem] border-t",
          "lg:inset-0 lg:w-full lg:h-full lg:rounded-none lg:border-0",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="lg:hidden w-full flex justify-center pt-3 pb-1 shrink-0 cursor-grab active:cursor-grabbing">
          <div className="w-12 h-1.5 bg-muted-foreground/20 rounded-full" />
        </div>

        <div
          ref={headerRef}
          className="flex items-center justify-between px-6 py-5 border-b border-border/40 shrink-0 select-none"
        >
          <div className="flex items-center gap-3">
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              className="p-2.5 bg-primary/10 rounded-xl text-primary"
            >
              <FileBox size={20} />
            </motion.div>
            <h2 className="font-bold text-lg tracking-tight">
              {t("fileDetails")}
            </h2>
          </div>
          <motion.button
            aria-label={tCommon("close")}
            whileHover={{ scale: 1.1, rotate: 90 }}
            whileTap={{ scale: 0.9 }}
            onClick={onClose}
            className="p-2 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <X size={20} />
          </motion.button>
        </div>

        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          <FilePreview file={file} variant="desktop" />

          <motion.div
            variants={contentVariants}
            initial="hidden"
            animate="visible"
            className="flex-1 overflow-y-auto p-6 space-y-8 no-scrollbar pb-24 lg:pb-8 lg:w-1/2"
          >
            <FilePreview file={file} variant="mobile" />

            <motion.div
              variants={itemVariants}
              className="grid grid-cols-2 gap-3"
            >
              <motion.a
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                href={editorLink || driveViewerLink}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-2xl bg-primary/5 text-primary font-semibold text-sm hover:bg-primary/10 transition-colors border border-primary/10 ${sharePolicy?.preventDownload || file.isFolder ? "col-span-2" : ""}`}
              >
                <ExternalLink size={20} />
                {editorLink ? t("editFile") : t("openDrive")}
              </motion.a>
              {!sharePolicy?.preventDownload && !file.isFolder && (
                <motion.a
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  href={buildDownloadUrl(file.id, {
                    shareToken,
                    accessToken: folderTokens[file.parents?.[0] ?? ""],
                  })}
                  download
                  className="flex flex-col items-center justify-center gap-2 p-4 rounded-2xl bg-secondary text-secondary-foreground font-semibold text-sm hover:bg-secondary/80 transition-colors border border-border/50"
                >
                  <Download size={20} />
                  {t("download")}
                </motion.a>
              )}
            </motion.div>

            <div className="grid grid-cols-3 gap-3">
              <QuickStat
                icon={HardDrive}
                label={t("size")}
                value={file.size ? formatBytes(Number(file.size)) : "-"}
              />
              <QuickStat
                icon={Calendar}
                label={t("modified")}
                value={
                  file.modifiedTime
                    ? new Date(file.modifiedTime).toLocaleDateString(locale, {
                        day: "numeric",
                        month: "short",
                      })
                    : "-"
                }
              />
              <QuickStat
                icon={FileType}
                label={t("extension")}
                value={file.name.split(".").pop()?.toUpperCase() || "FILE"}
              />
              {metadata?.width && (
                <QuickStat
                  icon={Maximize2}
                  label={t("dimensions")}
                  value={`${metadata.width} x ${metadata.height}`}
                />
              )}
              {durationMillis && (
                <QuickStat
                  icon={Clock}
                  label={t("duration")}
                  value={formatDuration(durationMillis / 1000)}
                />
              )}
            </div>

            <motion.div
              variants={itemVariants}
              className="space-y-4 bg-card/30 rounded-2xl p-2 border border-border/30"
            >
              <div className="flex items-center gap-2 px-2 pb-2 border-b border-border/30">
                <History size={16} className="text-primary" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {t("fileProperties")}
                </h4>
              </div>
              <div className="px-1 flex flex-col">
                <DetailRow
                  icon={Calendar}
                  label={t("modified")}
                  value={
                    file.modifiedTime
                      ? new Date(file.modifiedTime).toLocaleString(locale, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })
                      : "-"
                  }
                />
                <DetailRow
                  icon={Calendar}
                  label={t("created")}
                  value={
                    file.createdTime
                      ? new Date(file.createdTime).toLocaleString(locale, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })
                      : "-"
                  }
                />
                <DetailRow
                  icon={HardDrive}
                  label={t("location")}
                  value={pathLoading ? t("loading") : pathString}
                  copyable={true}
                />
                {canShowAuthor && file.owners?.[0] && (
                  <DetailRow
                    icon={User}
                    label={t("owner")}
                    value={file.owners[0].displayName}
                  />
                )}
                {canShowAuthor && file.lastModifyingUser && (
                  <DetailRow
                    icon={Edit3}
                    label={t("editor")}
                    value={file.lastModifyingUser.displayName}
                  />
                )}
                {file.md5Checksum && (
                  <div className="pt-4 px-2">
                    <div className="flex items-center gap-2 mb-2 text-muted-foreground">
                      <Hash size={14} />
                      <span className="text-xs font-bold uppercase">
                        {t("md5")}
                      </span>
                    </div>
                    <div className="p-3 bg-muted/50 rounded-xl border border-border/50 font-mono text-[10px] break-all select-all text-muted-foreground hover:text-foreground transition-colors cursor-text hover:bg-muted">
                      {file.md5Checksum}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        </div>

        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1, transition: { delay: 0.3 } }}
          className="p-6 border-t border-border/40 bg-background"
        >
          {!sharePolicy?.preventDownload && (
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={handleCopyLink}
              className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-foreground text-background hover:bg-foreground/90 font-bold text-sm shadow-xl shadow-foreground/5 transition-all"
            >
              <LinkIcon size={18} />
              {t("copyDirectLink")}
            </motion.button>
          )}
        </motion.div>
      </motion.div>
    </>
  );
}

const areDetailsPropsEqual = (
  prevProps: DetailsPanelProps,
  nextProps: DetailsPanelProps,
) => {
  return prevProps.file.id === nextProps.file.id;
};

export default memo(DetailsPanelInner, areDetailsPropsEqual);
