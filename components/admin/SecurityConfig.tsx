"use client";

import React, { useEffect, useState } from "react";
import { useAppStore } from "@/lib/store";
import { useUser } from "@/hooks/useUser";
import {
  useAdminConfigQuery,
  useUpdateConfigMutation,
} from "@/hooks/useConfig";
import { EyeOff, UserX, Bell, HardDrive } from "lucide-react";
import { FormSkeleton } from "@/components/admin/skeletons";
import { useTranslations } from "next-intl";
import { logger } from "@/lib/logger";

interface NotificationStatus {
  discord: boolean;
  telegram: boolean;
}

export default function SecurityConfig() {
  const t = useTranslations("SecurityConfig");
  const addToast = useAppStore((state) => state.addToast);
  const user = useUser();
  const { data: config, isLoading } = useAdminConfigQuery();
  const updateConfig = useUpdateConfigMutation();
  const [notificationStatus, setNotificationStatus] =
    useState<NotificationStatus | null>(null);

  const hideAuthor = config?.hideAuthor ?? null;
  const disableGuestLogin = config?.disableGuestLogin ?? null;

  useEffect(() => {
    fetch("/api/admin/config")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.notifications) setNotificationStatus(data.notifications);
      })
      .catch((err) =>
        logger.error({ err }, "[SecurityConfig] Failed to load config"),
      );
  }, []);

  const [showLocalPassword, setShowLocalPassword] = useState(false);
  const [localPassword, setLocalPassword] = useState("");
  const isLocalLocked = config?.localStorageAuthEnabled ?? false;

  if (user?.role !== "ADMIN") return null;

  const handleLocalToggle = async (checked: boolean) => {
    // Locking without a password would shut everyone out, so turning it on
    // only opens the form; saving the password is what locks.
    setShowLocalPassword(checked);
    if (!checked && isLocalLocked) {
      await updateConfig
        .mutateAsync({ localStorageAuthEnabled: false })
        .catch(() => {});
    }
  };

  const handleLocalPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateConfig.mutateAsync({
        localStorageAuthEnabled: true,
        localStoragePassword: localPassword,
      });
      setLocalPassword("");
      addToast({ message: t("localPasswordSaved"), type: "success" });
    } catch {
      // The mutation already reports the error.
    }
  };

  const handleToggle = async (
    key: "hideAuthor" | "disableGuestLogin",
    value: boolean,
  ) => {
    try {
      await updateConfig.mutateAsync({ [key]: value });
      addToast({
        message: t("saveSuccess", {
          setting: key,
          status: value ? t("enabled") : t("disabled"),
        }),
        type: "success",
      });
    } catch {
      addToast({
        message: t("saveFailed"),
        type: "error",
      });
    }
  };

  return (
    <div>
      <h2 className="text-2xl font-semibold mb-6">{t("title")}</h2>
      {isLoading ? (
        <FormSkeleton fields={4} />
      ) : (
        <div className="bg-card border rounded-lg p-6 space-y-4 divide-y divide-border">
          <div className="flex items-center justify-between pt-4 first:pt-0">
            <label
              htmlFor="hideAuthor"
              className="flex items-center gap-3 cursor-pointer"
            >
              <EyeOff className="h-8 w-8 text-muted-foreground" />
              <div>
                <p className="font-semibold">{t("hideAuthor")}</p>
                <p className="text-sm text-muted-foreground">
                  {t("hideAuthorDesc")}
                </p>
              </div>
            </label>
            <input
              id="hideAuthor"
              type="checkbox"
              checked={hideAuthor || false}
              onChange={(e) => handleToggle("hideAuthor", e.target.checked)}
              className="ml-auto h-5 w-5 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between pt-4 first:pt-0">
            <label
              htmlFor="disableGuestLogin"
              className="flex items-center gap-3 cursor-pointer"
            >
              <UserX className="h-8 w-8 text-muted-foreground" />
              <div>
                <p className="font-semibold">{t("disableGuestLogin")}</p>
                <p className="text-sm text-muted-foreground">
                  {t("disableGuestLoginDesc")}
                </p>
              </div>
            </label>
            <input
              id="disableGuestLogin"
              type="checkbox"
              checked={disableGuestLogin || false}
              onChange={(e) =>
                handleToggle("disableGuestLogin", e.target.checked)
              }
              className="ml-auto h-5 w-5 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
            />
          </div>

          <div className="pt-4 first:pt-0">
            <div className="flex items-center justify-between">
              <label
                htmlFor="localStorageAuth"
                className="flex items-center gap-3 cursor-pointer"
              >
                <HardDrive className="h-8 w-8 text-muted-foreground" />
                <div>
                  <p className="font-semibold">{t("localPassword")}</p>
                  <p className="text-sm text-muted-foreground">
                    {t("localPasswordDesc")}
                  </p>
                </div>
              </label>
              <input
                id="localStorageAuth"
                type="checkbox"
                checked={isLocalLocked || showLocalPassword}
                onChange={(e) => handleLocalToggle(e.target.checked)}
                className="ml-auto h-5 w-5 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
              />
            </div>
            {(isLocalLocked || showLocalPassword) && (
              <form
                onSubmit={handleLocalPassword}
                className="mt-3 flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="password"
                  autoComplete="new-password"
                  aria-label={t("localPasswordNew")}
                  placeholder={t("localPasswordNew")}
                  value={localPassword}
                  onChange={(e) => setLocalPassword(e.target.value)}
                  minLength={8}
                  required
                  className="flex-1 px-3 py-2 rounded-lg border bg-background focus:ring-2 focus:ring-primary focus:outline-none text-sm"
                />
                <button
                  type="submit"
                  disabled={updateConfig.isPending}
                  className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {t("localPasswordSave")}
                </button>
              </form>
            )}
          </div>

          <div className="pt-4 first:pt-0">
            <div className="flex items-center gap-3">
              <Bell className="h-8 w-8 text-muted-foreground" />
              <div>
                <p className="font-semibold">{t("notificationsTitle")}</p>
                <p className="text-sm text-muted-foreground">
                  {notificationStatus ? (
                    <span className="inline-flex gap-2">
                      <ChannelBadge
                        label={t("discord")}
                        enabled={notificationStatus.discord}
                        notConfigured={t("notConfigured")}
                      />
                      <ChannelBadge
                        label={t("telegram")}
                        enabled={notificationStatus.telegram}
                        notConfigured={t("notConfigured")}
                      />
                    </span>
                  ) : (
                    t("notConfigured")
                  )}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ChannelBadge({
  label,
  enabled,
  notConfigured,
}: {
  label: string;
  enabled: boolean;
  notConfigured: string;
}) {
  return (
    <span
      className={
        enabled
          ? "rounded-full bg-green-100 text-green-700 px-2 py-0.5 text-xs font-medium"
          : "rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-xs font-medium"
      }
    >
      {label}: {enabled ? "✓" : notConfigured}
    </span>
  );
}
