"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useAppStore } from "@/lib/store";
import { useConfirm } from "@/components/providers/ModalProvider";
import {
  Loader2,
  Trash2,
  Plus,
  HardDrive,
  Lock,
  FileCog,
  Search,
  FolderSymlink,
  User,
  KeyRound,
  FolderInput,
} from "lucide-react";
import { AnimatePresence } from "framer-motion";
import { useTranslations } from "next-intl";
import { useApiError } from "@/hooks/useApiError";
import { getErrorMessage } from "@/lib/errors";
import { parseManualDrivesFromEnv } from "@/lib/manual-drives";
import { logger } from "@/lib/logger";
import ModalShell from "@/components/ui/ModalShell";

interface ManualDrive {
  id: string;
  name: string;
  isProtected?: boolean;
  source?: "db" | "env";
}

interface ScannedDrive {
  id: string;
  name: string;
  kind: "teamDrive" | "sharedFolder";
  owner?: string;
}

interface ManualDriveResponse {
  drives: ManualDrive[];
  code?: string;
}

export default function ManualDrivesManager() {
  const { addToast } = useAppStore();
  const t = useTranslations("ManualDrivesManager");
  const apiError = useApiError();
  const { confirm } = useConfirm();
  const [dbDrives, setDbDrives] = useState<ManualDrive[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scannedDrives, setScannedDrives] = useState<ScannedDrive[]>([]);

  const [driveToConfigure, setDriveToConfigure] = useState<ScannedDrive | null>(
    null,
  );
  const [configName, setConfigName] = useState("");
  const [configPassword, setConfigPassword] = useState("");

  const [formData, setFormData] = useState({
    id: "",
    name: "",
    password: "",
  });

  const envDrives = useMemo<ManualDrive[]>(
    () =>
      parseManualDrivesFromEnv(process.env.NEXT_PUBLIC_MANUAL_DRIVES).map(
        (drive) => ({ ...drive, source: "env" }),
      ),
    [],
  );

  const fetchDrives = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/manual-drives");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: ManualDrive[] = await res.json();
      setDbDrives(data.map((drive) => ({ ...drive, source: "db" as const })));
    } catch (e) {
      logger.error({ err: e }, "[ManualDrives] Failed to load drives");
      addToast({ message: t("loadFailed"), type: "error" });
    } finally {
      setIsLoading(false);
    }
  }, [addToast, t]);

  useEffect(() => {
    fetchDrives();
  }, [fetchDrives]);

  const allDrives = useMemo(() => {
    const dbIds = new Set(dbDrives.map((d) => d.id));
    const filteredEnv = envDrives.filter((d) => !dbIds.has(d.id));
    return [...dbDrives, ...filteredEnv];
  }, [dbDrives, envDrives]);

  const handleSubmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await addDrive(formData.id, formData.name, formData.password)) {
      setFormData({ id: "", name: "", password: "" });
    }
  };

  const handleConfigureSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveToConfigure) return;
    if (await addDrive(driveToConfigure.id, configName, configPassword)) {
      setDriveToConfigure(null);
      setConfigName("");
      setConfigPassword("");
    }
  };

  /** Whether the drive was saved; the form keeps its values otherwise. */
  const addDrive = async (
    id: string,
    name: string,
    password?: string,
  ): Promise<boolean> => {
    if (envDrives.some((d) => d.id === id)) {
      if (
        !(await confirm(t("confirmOverwrite"), {
          title: t("overwriteTitle"),
          confirmText: t("yesOverwrite"),
          cancelText: t("cancel"),
        }))
      ) {
        return false;
      }
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/admin/manual-drives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, name, password }),
      });

      const data: ManualDriveResponse = await res.json();
      if (!res.ok) throw new Error(apiError(data, t("addFailed")));

      addToast({ message: t("addSuccess"), type: "success" });
      const newDbDrives = data.drives.map((drive) => ({
        ...drive,
        source: "db" as const,
      }));
      setDbDrives(newDbDrives);
      return true;
    } catch (error: unknown) {
      addToast({ message: getErrorMessage(error), type: "error" });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (
      !(await confirm(t("confirmDelete"), {
        variant: "destructive",
        confirmText: t("delete"),
        title: t("deleteTitle"),
      }))
    )
      return;
    try {
      const res = await fetch("/api/admin/manual-drives", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: ManualDriveResponse = await res.json();
      setDbDrives(
        data.drives.map((drive) => ({ ...drive, source: "db" as const })),
      );
      addToast({ message: t("deleted"), type: "success" });
    } catch (e) {
      logger.error({ err: e }, "[ManualDrives] Delete error");
      addToast({ message: t("deleteFailed"), type: "error" });
    }
  };

  const handleScanDrives = async () => {
    setIsScanning(true);
    try {
      const res = await fetch("/api/admin/drives/scan");
      if (res.ok) {
        const data: ScannedDrive[] = await res.json();
        setScannedDrives(data);
        if (data.length === 0) {
          addToast({
            message: t("noDrivesFound"),
            type: "info",
          });
        }
      } else {
        throw new Error(t("scanError"));
      }
    } catch (error: unknown) {
      addToast({ message: getErrorMessage(error), type: "error" });
    } finally {
      setIsScanning(false);
    }
  };

  const openConfigureModal = (drive: ScannedDrive) => {
    setDriveToConfigure(drive);
    setConfigName(drive.name);
    setConfigPassword("");
  };

  return (
    <>
      <div>
        <h2 className="text-2xl font-semibold mb-6">{t("title")}</h2>

        <div className="bg-card border rounded-lg p-6 mb-8">
          <h3 className="text-lg font-medium mb-4">{t("addShortcut")}</h3>
          <form
            onSubmit={handleSubmitManual}
            className="grid gap-4 md:grid-cols-2 lg:grid-cols-4 items-end"
          >
            <div>
              <label
                htmlFor="drive-id"
                className="text-xs font-semibold text-muted-foreground uppercase"
              >
                {t("folderId")}
              </label>
              <input
                id="drive-id"
                required
                placeholder={t("folderIdPlaceholder")}
                value={formData.id}
                onChange={(e) =>
                  setFormData({ ...formData, id: e.target.value })
                }
                className="w-full mt-1 px-3 py-2 bg-background border rounded-md focus:ring-2 focus:ring-primary outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="drive-name"
                className="text-xs font-semibold text-muted-foreground uppercase"
              >
                {t("displayName")}
              </label>
              <input
                id="drive-name"
                required
                placeholder={t("displayNamePlaceholder")}
                value={formData.name}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
                className="w-full mt-1 px-3 py-2 bg-background border rounded-md focus:ring-2 focus:ring-primary outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="drive-password"
                className="text-xs font-semibold text-muted-foreground uppercase"
              >
                {t("passwordOptional")}
              </label>
              <input
                id="drive-password"
                type="password"
                placeholder={t("passwordPlaceholder")}
                value={formData.password}
                onChange={(e) =>
                  setFormData({ ...formData, password: e.target.value })
                }
                className="w-full mt-1 px-3 py-2 bg-background border rounded-md focus:ring-2 focus:ring-primary outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex items-center justify-center gap-2 bg-primary text-primary-foreground py-2 px-4 rounded-md hover:bg-primary/90 disabled:opacity-50"
            >
              {isSubmitting ? (
                <Loader2 className="animate-spin" size={18} />
              ) : (
                <Plus size={18} />
              )}
              {t("add")}
            </button>
          </form>
        </div>

        <div className="bg-card border rounded-lg p-6 mb-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-medium">{t("autoDiscovery")}</h3>
            <button
              onClick={handleScanDrives}
              disabled={isScanning}
              className="flex items-center gap-2 px-3 py-1.5 bg-secondary hover:bg-secondary/80 rounded-md text-sm font-medium transition-colors disabled:opacity-50"
            >
              {isScanning ? (
                <Loader2 className="animate-spin" size={16} />
              ) : (
                <Search size={16} />
              )}
              {t("scanDrive")}
            </button>
          </div>

          {scannedDrives.length > 0 && (
            <div className="grid gap-2 max-h-80 overflow-y-auto border rounded-md p-2">
              {scannedDrives.map((drive) => {
                const isAdded = allDrives.some((d) => d.id === drive.id);
                return (
                  <div
                    key={drive.id}
                    className="flex items-center justify-between p-3 hover:bg-muted/50 rounded-md border border-transparent hover:border-border transition-colors"
                  >
                    <div className="flex items-center gap-3 overflow-hidden">
                      <div
                        className={`p-2 rounded-lg ${drive.kind === "teamDrive" ? "bg-blue-100 text-blue-600 dark:bg-blue-900/30" : "bg-purple-100 text-purple-600 dark:bg-purple-900/30"}`}
                      >
                        {drive.kind === "teamDrive" ? (
                          <HardDrive size={18} />
                        ) : (
                          <FolderSymlink size={18} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">
                          {drive.name}
                        </p>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span className="truncate font-mono bg-muted px-1.5 py-0.5 rounded">
                            {drive.id}
                          </span>
                          {drive.owner && (
                            <span className="flex items-center gap-1">
                              <User size={10} /> {drive.owner}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {isAdded ? (
                      <span className="text-xs font-medium text-muted-foreground bg-muted px-3 py-1.5 rounded-md">
                        {t("alreadyAdded")}
                      </span>
                    ) : (
                      <button
                        onClick={() => openConfigureModal(drive)}
                        className="text-xs font-medium bg-primary/10 text-primary hover:bg-primary/20 px-3 py-1.5 rounded-md transition-colors"
                      >
                        {t("configureAdd")}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <h3 className="text-lg font-medium mb-4">{t("activeDrives")}</h3>
          {isLoading ? (
            <div className="flex justify-center p-8">
              <Loader2 className="animate-spin" />
            </div>
          ) : allDrives.length === 0 ? (
            <p className="text-muted-foreground italic">
              {t("noManualDrives")}
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {allDrives.map((drive) => (
                <div
                  key={drive.id}
                  className="flex items-center justify-between p-4 bg-card border rounded-lg shadow-sm relative overflow-hidden"
                >
                  {drive.source === "env" && (
                    <div className="absolute top-0 right-0 bg-muted px-2 py-0.5 text-[10px] text-muted-foreground rounded-bl-md border-l border-b border-border">
                      {t("configEnv")}
                    </div>
                  )}
                  <div className="flex items-center gap-3 overflow-hidden">
                    <div
                      className={`p-2 rounded-full ${drive.source === "env" ? "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400" : drive.isProtected ? "bg-amber-100 text-amber-600" : "bg-blue-100 text-blue-600"}`}
                    >
                      {drive.source === "env" ? (
                        <FileCog size={20} />
                      ) : (
                        <HardDrive size={20} />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{drive.name}</p>
                      <p className="text-xs text-muted-foreground truncate font-mono">
                        {drive.id}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {drive.isProtected && (
                      <div title={t("passwordProtected")}>
                        <Lock size={14} className="text-amber-500" />
                      </div>
                    )}
                    {drive.source === "db" ? (
                      <button
                        onClick={() => handleDelete(drive.id)}
                        className="p-2 text-destructive hover:bg-destructive/10 rounded-md transition-colors"
                        title={t("deleteFromDb")}
                      >
                        <Trash2 size={18} />
                      </button>
                    ) : (
                      <div title={t("lockedEnv")}>
                        <Lock
                          size={18}
                          className="text-muted-foreground/30 p-2 box-content"
                        />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {driveToConfigure && (
          <ModalShell
            onClose={() => setDriveToConfigure(null)}
            variant="slideUp"
            className="bg-card border"
            title={t("configureDrive")}
          >
            <p className="-mt-3 mb-4 text-sm text-muted-foreground">
              {t("configureDesc")}
            </p>
            <div className="bg-muted/50 p-3 rounded-lg mb-4 text-sm border border-border/50">
              <p className="font-semibold text-foreground flex items-center gap-2">
                <HardDrive size={14} /> {driveToConfigure.name}
              </p>
              <p className="font-mono text-xs text-muted-foreground mt-1">
                {driveToConfigure.id}
              </p>
            </div>

            <form onSubmit={handleConfigureSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="config-name"
                  className="text-xs font-semibold text-muted-foreground uppercase mb-1.5 block"
                >
                  {t("displayName")}
                </label>
                <div className="relative">
                  <FolderInput className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <input
                    id="config-name"
                    required
                    value={configName}
                    onChange={(e) => setConfigName(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 bg-background border rounded-lg focus:ring-2 focus:ring-primary outline-none"
                    placeholder={t("folderNamePlaceholder")}
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="config-password"
                  className="text-xs font-semibold text-muted-foreground uppercase mb-1.5 block"
                >
                  {t("passwordOptional")}
                </label>
                <div className="relative">
                  <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <input
                    id="config-password"
                    type="password"
                    value={configPassword}
                    onChange={(e) => setConfigPassword(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 bg-background border rounded-lg focus:ring-2 focus:ring-primary outline-none"
                    placeholder={t("publicAccessPlaceholder")}
                  />
                </div>
                <p className="text-[10px] text-muted-foreground mt-1.5">
                  {t("passwordDesc")}
                </p>
              </div>

              <div className="flex gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setDriveToConfigure(null)}
                  className="flex-1 py-2.5 border rounded-lg hover:bg-accent font-medium text-sm transition-colors"
                >
                  {t("cancel")}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 font-medium text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <Loader2 className="animate-spin" size={16} />
                  ) : (
                    t("saveAdd")
                  )}
                </button>
              </div>
            </form>
          </ModalShell>
        )}
      </AnimatePresence>
    </>
  );
}
