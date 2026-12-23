"use client";

import React, { useState, useEffect } from "react";
import { useAppStore } from "@/lib/store";
import {
  useAdminConfigQuery,
  useUpdateConfigMutation,
} from "@/hooks/useConfig";
import {
  Loader2,
  Palette,
  Type,
  Image as ImageIcon,
  Globe,
  Save,
  RotateCcw,
} from "lucide-react";
import { FormSkeleton } from "@/components/admin/skeletons";
import { useTranslations } from "next-intl";

export default function BrandingConfig() {
  const t = useTranslations("BrandingConfig");
  const addToast = useAppStore((state) => state.addToast);
  const { data: config, isLoading } = useAdminConfigQuery();
  const updateConfig = useUpdateConfigMutation();

  const [formState, setFormState] = useState({
    appName: "",
    logoUrl: "",
    faviconUrl: "",
    primaryColor: "",
  });

  useEffect(() => {
    if (!config) return;
    setFormState({
      appName: config.appName || "Zee Index",
      logoUrl: config.logoUrl || "",
      faviconUrl: config.faviconUrl || "",
      primaryColor: config.primaryColor || "",
    });
  }, [config]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormState((prev) => ({ ...prev, [name]: value }));
  };

  const handleResetColor = () => {
    setFormState((prev) => ({ ...prev, primaryColor: "" }));
    addToast({
      message: t("resetToast"),
      type: "info",
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateConfig.mutate(formState, {
      onSuccess: () => addToast({ message: t("savedToast"), type: "success" }),
    });
  };

  if (isLoading)
    return (
      <div>
        <h2 className="text-2xl font-semibold mb-6">{t("title")}</h2>
        <FormSkeleton fields={4} />
      </div>
    );

  return (
    <div>
      <h2 className="text-2xl font-semibold mb-6">{t("title")}</h2>
      <div className="bg-card border rounded-lg p-6">
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-2">
            <label
              htmlFor="branding-appName"
              className="text-sm font-medium flex items-center gap-2"
            >
              <Type size={16} className="text-primary" /> {t("appName")}
            </label>
            <input
              id="branding-appName"
              name="appName"
              value={formState.appName}
              onChange={handleChange}
              className="w-full px-3 py-2 bg-background border rounded-md focus:ring-2 focus:ring-primary outline-none"
              placeholder={t("appNamePlaceholder")}
            />
            <p className="text-xs text-muted-foreground">{t("appNameHelp")}</p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="branding-primaryColor"
              className="text-sm font-medium flex items-center gap-2"
            >
              <Palette size={16} className="text-primary" /> {t("primaryColor")}
            </label>
            <div className="flex gap-4 items-center">
              <div className="relative">
                <input
                  type="color"
                  aria-label={t("primaryColor")}
                  name="primaryColor"
                  value={formState.primaryColor || "#000000"}
                  onChange={handleChange}
                  className="h-10 w-20 cursor-pointer rounded border p-1 bg-background"
                />
              </div>
              <input
                id="branding-primaryColor"
                type="text"
                name="primaryColor"
                value={formState.primaryColor}
                onChange={handleChange}
                className="flex-1 px-3 py-2 bg-background border rounded-md focus:ring-2 focus:ring-primary outline-none uppercase"
                placeholder={t("taglinePlaceholder")}
              />
              <button
                type="button"
                onClick={handleResetColor}
                className="p-2.5 bg-secondary hover:bg-secondary/80 rounded-md transition-colors"
                title={t("resetDefault")}
              >
                <RotateCcw size={18} />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("primaryColorHelp")}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label
                htmlFor="branding-logoUrl"
                className="text-sm font-medium flex items-center gap-2"
              >
                <ImageIcon size={16} className="text-primary" /> {t("logoUrl")}
              </label>
              <input
                id="branding-logoUrl"
                name="logoUrl"
                value={formState.logoUrl}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-background border rounded-md focus:ring-2 focus:ring-primary outline-none"
                placeholder={t("logoUrlPlaceholder")}
              />
              <p className="text-xs text-muted-foreground">
                {t("logoUrlHelp")}
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="branding-faviconUrl"
                className="text-sm font-medium flex items-center gap-2"
              >
                <Globe size={16} className="text-primary" /> {t("faviconUrl")}
              </label>
              <input
                id="branding-faviconUrl"
                name="faviconUrl"
                value={formState.faviconUrl}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-background border rounded-md focus:ring-2 focus:ring-primary outline-none"
                placeholder={t("faviconUrlPlaceholder")}
              />
              <p className="text-xs text-muted-foreground">
                {t("faviconUrlHelp")}
              </p>
            </div>
          </div>

          <div className="pt-4 border-t">
            <button
              type="submit"
              disabled={updateConfig.isPending}
              className="px-6 py-2.5 bg-primary text-primary-foreground rounded-lg font-medium hover:bg-primary/90 disabled:opacity-50 flex items-center gap-2 transition-all"
            >
              {updateConfig.isPending ? (
                <Loader2 className="animate-spin" size={18} />
              ) : (
                <Save size={18} />
              )}
              {t("saveChanges")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
