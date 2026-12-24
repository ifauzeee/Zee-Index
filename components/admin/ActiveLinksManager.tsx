"use client";

import React from "react";
import { useAppStore, FileRequestLink } from "@/lib/store";
import { useConfirm } from "@/components/providers/ModalProvider";
import { motion, AnimatePresence } from "framer-motion";
import {
  Trash2,
  Copy,
  Link as LinkIcon,
  Clock,
  UploadCloud,
  Network,
} from "lucide-react";
import Link from "next/link";
import { cn, copyText } from "@/lib/utils";
import { useFormatter, useTranslations } from "next-intl";
import {
  useFileRequestsQuery,
  useRemoveFileRequestMutation,
} from "@/hooks/useFileRequests";

export default function ActiveLinksManager() {
  const { addToast } = useAppStore();
  const { confirm } = useConfirm();
  const t = useTranslations("AdminPage");
  const format = useFormatter();
  const { data: fileRequests = [] } = useFileRequestsQuery();
  const removeFileRequest = useRemoveFileRequestMutation();

  const handleCopy = async (text: string) => {
    const copied = await copyText(text);
    addToast({
      message: t(copied ? "linkCopied" : "copyFailed"),
      type: copied ? "success" : "error",
    });
  };

  const handleDelete = async (item: FileRequestLink) => {
    if (
      await confirm(t("revokeConfirm"), {
        title: t("revokeTitle"),
        variant: "destructive",
        confirmText: t("revokeButton"),
      })
    ) {
      removeFileRequest.mutate(item.token);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex items-center gap-2 border-b pb-2 mb-4">
        <Network className="text-purple-500" />
        <h3 className="text-lg font-bold">{t("activeLinkManagement")}</h3>
        <Link
          href="/admin/share-links"
          className="ml-auto text-sm font-medium text-primary hover:underline"
        >
          {t("manageShareLinks")}
        </Link>
      </div>

      {fileRequests.length === 0 ? (
        <div className="text-center py-12 bg-card border rounded-xl border-dashed">
          <LinkIcon className="h-12 w-12 mx-auto mb-3 text-muted-foreground/50" />
          <p className="text-muted-foreground">{t("noActiveLinks")}</p>
        </div>
      ) : (
        <div className="max-w-xl">
          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-2 mb-2">
              <UploadCloud size={16} /> {t("requestUpload")}
            </h4>
            <AnimatePresence>
              {fileRequests.map((req) => {
                const isExpired = req.expiresAt < Date.now();
                const publicUrl = `${window.location.origin}/request/${req.token}`;
                return (
                  <motion.div
                    key={req.token}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    className={cn(
                      "bg-card border rounded-xl p-4 shadow-sm relative overflow-hidden",
                      isExpired && "opacity-70 grayscale-[0.5]",
                    )}
                  >
                    <div className="flex flex-col gap-3">
                      <div className="flex justify-between items-start gap-2">
                        <div className="min-w-0">
                          <h4 className="font-semibold text-base truncate pr-2">
                            {req.title}
                          </h4>
                          <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                            <Clock size={12} /> {t("expiresShort")}{" "}
                            {format.dateTime(req.expiresAt, {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wide shrink-0",
                            isExpired
                              ? "bg-red-100 text-red-700 dark:bg-red-900/30"
                              : "bg-green-100 text-green-700 dark:bg-green-900/30",
                          )}
                        >
                          {isExpired ? t("expired") : t("active")}
                        </span>
                      </div>

                      <div className="bg-muted/50 rounded-lg p-2 flex items-center gap-2">
                        <p className="text-xs font-mono text-muted-foreground truncate flex-1">
                          {publicUrl}
                        </p>
                        <button
                          onClick={() => handleCopy(publicUrl)}
                          aria-label={`${t("copyUrl")}: ${req.title}`}
                          className="p-1.5 hover:bg-background rounded shadow-sm"
                        >
                          <Copy size={14} />
                        </button>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t mt-1">
                        <span className="text-xs font-medium bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 px-2 py-1 rounded">
                          {t("folderLabel")} {req.folderName}
                        </span>

                        <button
                          onClick={() => handleDelete(req)}
                          className="text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 p-2 rounded-lg transition-colors flex items-center gap-1 text-xs font-medium"
                        >
                          <Trash2 size={16} /> {t("delete")}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </div>
      )}
    </section>
  );
}
