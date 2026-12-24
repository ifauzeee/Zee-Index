"use client";

import React, { useState } from "react";
import {
  Smartphone,
  KeyRound,
  Search,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  Loader2,
  UserCircle2,
  CheckCircle2,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import { useConfirm } from "@/components/providers/ModalProvider";
import { useTranslations } from "next-intl";
import { useApiError } from "@/hooks/useApiError";

export default function UserPasswordManager() {
  const t = useTranslations("UserPasswordManager");
  const apiError = useApiError();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isChecking, setIsChecking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState<{
    hasPassword: boolean;
    twoFactorEnabled: boolean;
    checked: boolean;
  } | null>(null);
  const { addToast } = useAppStore();
  const { confirm } = useConfirm();

  const handleCheck = async () => {
    if (!email.trim()) return;
    setIsChecking(true);
    try {
      const res = await fetch(
        `/api/admin/user-password?email=${encodeURIComponent(email)}`,
      );
      const data = await res.json();
      if (res.ok) {
        setStatus({
          hasPassword: data.hasPassword,
          twoFactorEnabled: data.twoFactorEnabled,
          checked: true,
        });
      } else {
        throw new Error(apiError(data, t("checkFailed")));
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : t("checkFailed");
      addToast({ message, type: "error" });
    } finally {
      setIsChecking(false);
    }
  };

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/admin/user-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (res.ok) {
        addToast({
          message: t("passwordSet", { email }),
          type: "success",
        });
        setPassword("");
        handleCheck(); // Refresh status
      } else {
        throw new Error(apiError(data, t("setFailed")));
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : t("setFailed");
      addToast({ message, type: "error" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeletePassword = async () => {
    if (!email.trim()) return;
    if (
      await confirm(t("removeConfirm", { email }), {
        title: t("removeTitle"),
        variant: "destructive",
      })
    ) {
      setIsSubmitting(true);
      try {
        const res = await fetch(
          `/api/admin/user-password?email=${encodeURIComponent(email)}`,
          {
            method: "DELETE",
          },
        );
        const data = await res.json();
        if (res.ok) {
          addToast({
            message: t("passwordRemoved", { email }),
            type: "success",
          });
          handleCheck(); // Refresh status
        } else {
          throw new Error(apiError(data, t("removeFailed")));
        }
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : t("removeFailed");
        addToast({ message, type: "error" });
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleResetTwoFactor = async () => {
    if (
      !(await confirm(t("reset2faConfirm", { email }), {
        title: t("reset2fa"),
        variant: "destructive",
      }))
    )
      return;
    setIsSubmitting(true);
    try {
      const res = await fetch(
        `/api/admin/user-2fa?email=${encodeURIComponent(email)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error(t("reset2faFailed"));
      addToast({ message: t("reset2faDone", { email }), type: "success" });
      handleCheck();
    } catch {
      addToast({ message: t("reset2faFailed"), type: "error" });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 border-b pb-4">
        <div className="p-2 bg-primary/10 rounded-lg text-primary">
          <KeyRound size={20} />
        </div>
        <div>
          <h3 className="text-lg font-bold">{t("title")}</h3>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Search & Status */}
        <div className="space-y-4">
          <div className="bg-card border rounded-xl p-6 shadow-sm">
            <h4 className="text-sm font-semibold mb-4 uppercase tracking-wider text-muted-foreground">
              {t("checkUserStatus")}
            </h4>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setStatus(null);
                  }}
                  placeholder={t("emailPlaceholder")}
                  className="w-full pl-9 pr-4 py-2 rounded-lg border bg-background focus:ring-2 focus:ring-primary focus:outline-none text-sm"
                  onKeyDown={(e) => e.key === "Enter" && handleCheck()}
                />
              </div>
              <button
                onClick={handleCheck}
                disabled={isChecking || !email.trim()}
                className="px-4 py-2 bg-secondary text-secondary-foreground rounded-lg hover:bg-secondary/80 text-sm font-medium disabled:opacity-50 flex items-center gap-2"
              >
                {isChecking ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Search size={16} />
                )}
                <span>{t("check")}</span>
              </button>
            </div>

            {status?.checked && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={cn(
                  "mt-6 p-4 rounded-xl border flex items-center justify-between",
                  status.hasPassword
                    ? "bg-green-500/5 border-green-500/20"
                    : "bg-amber-500/5 border-amber-500/20",
                )}
              >
                <div className="flex items-center gap-3">
                  {status.hasPassword ? (
                    <div className="p-2 bg-green-500/10 rounded-full text-green-600">
                      <ShieldCheck size={20} />
                    </div>
                  ) : (
                    <div className="p-2 bg-amber-500/10 rounded-full text-amber-600">
                      <ShieldAlert size={20} />
                    </div>
                  )}
                  <div>
                    <p className="text-sm font-bold truncate max-w-[200px]">
                      {email}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {status.hasPassword
                        ? t("individualPasswordSet")
                        : t("noIndividualPassword")}
                    </p>
                  </div>
                </div>

                {status.hasPassword && (
                  <button
                    onClick={handleDeletePassword}
                    disabled={isSubmitting}
                    className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                    title={t("removePassword")}
                  >
                    <Trash2 size={18} />
                  </button>
                )}
              </motion.div>
            )}
            {status?.twoFactorEnabled && (
              <button
                onClick={handleResetTwoFactor}
                disabled={isSubmitting}
                className="mt-3 w-full px-4 py-2 border rounded-lg text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <Smartphone size={16} />
                <span>{t("reset2fa")}</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Set/Update Password Form */}
        <div className="bg-card border rounded-xl p-6 shadow-sm">
          <h4 className="text-sm font-semibold mb-4 uppercase tracking-wider text-muted-foreground">
            {t("setUpdatePassword")}
          </h4>
          <form onSubmit={handleSetPassword} className="space-y-4">
            <div className="space-y-2">
              <label
                htmlFor="password-target-email"
                className="text-xs font-medium text-muted-foreground ml-1"
              >
                {t("targetUserEmail")}
              </label>
              <div className="relative">
                <UserCircle2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <input
                  id="password-target-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("targetEmailPlaceholder")}
                  required
                  className="w-full pl-9 pr-4 py-2 rounded-lg border bg-background focus:ring-2 focus:ring-primary focus:outline-none text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="password-target-new"
                className="text-xs font-medium text-muted-foreground ml-1"
              >
                {t("newPassword")}
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <input
                  id="password-target-new"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  minLength={8}
                  className="w-full pl-9 pr-4 py-2 rounded-lg border bg-background focus:ring-2 focus:ring-primary focus:outline-none text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !email.trim() || password.length < 8}
              className="w-full py-2.5 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 font-bold disabled:opacity-50 flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              {isSubmitting ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <ShieldCheck size={18} />
              )}
              <span>
                {status?.hasPassword ? t("updatePassword") : t("setPassword")}
              </span>
            </button>
          </form>
        </div>
      </div>

      {/* Info Card */}
      <div className="bg-blue-500/5 border border-blue-500/10 rounded-xl p-4 flex gap-3 text-blue-600">
        <div className="shrink-0 pt-0.5">
          <CheckCircle2 size={16} />
        </div>
        <div className="text-xs space-y-1">
          <p className="font-bold">{t("howItWorks")}</p>
          <p>{t("howItWorksDesc")}</p>
        </div>
      </div>
    </div>
  );
}
