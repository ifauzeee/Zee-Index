"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import { motion, AnimatePresence } from "framer-motion";
import { Loader2, ShieldCheck, ShieldOff } from "lucide-react";
import Image from "next/image";
import { useAppStore } from "@/lib/store";
import { useConfirm } from "@/components/providers/ModalProvider";
import { useTranslations } from "next-intl";
import { useApiError } from "@/hooks/useApiError";

/** 6 digits from the app, or a 10-digit recovery code. */
const isCompleteCode = (code: string) =>
  code.length === 6 || code.length === 10;

export default function TwoFactorAuthSetup() {
  const [isEnabled, setIsEnabled] = useState<boolean | null>(null);
  const [setup, setSetup] = useState<{
    qrCodeDataURL: string;
    secret: string;
    recoveryCodes: string[];
  } | null>(null);
  const [verificationCode, setVerificationCode] = useState("");
  const [showDisableForm, setShowDisableForm] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const { addToast } = useAppStore();
  const { data: session } = useSession();
  const { confirm } = useConfirm();
  const t = useTranslations("TwoFactorAuthSetup");
  const apiError = useApiError();

  const checkStatus = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/auth/2fa/status");
      if (!response.ok) throw new Error(t("statusFailed"));
      const data = await response.json();
      setIsEnabled(data.isEnabled);
    } catch (err: unknown) {
      addToast({
        message: err instanceof Error ? err.message : "Error",
        type: "error",
      });
    } finally {
      setIsLoading(false);
    }
  }, [addToast, t]);

  useEffect(() => {
    if (session?.user) {
      checkStatus();
    }
  }, [session, checkStatus]);

  const handleGenerate = async () => {
    setIsLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/2fa/generate", {
        method: "POST",
      });
      if (!response.ok) throw new Error(t("qrGenerateFailed"));
      const data = await response.json();
      setSetup(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: verificationCode }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(apiError(data, t("verifyFailed")));
      addToast({ message: t("enabledSuccess"), type: "success" });
      setIsEnabled(true);
      setSetup(null);
      setVerificationCode("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setIsLoading(false);
    }
  };

  const handleDisableClick = () => {
    if (!isCompleteCode(verificationCode)) {
      setShowDisableForm(true);
      setError(t("disableCodePrompt"));
      return;
    }
    void handleDisableSubmit();
  };

  const handleDisableSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isCompleteCode(verificationCode)) {
      setShowDisableForm(true);
      setError(t("disableCodePrompt"));
      return;
    }
    if (
      !(await confirm(t("disableConfirm"), {
        variant: "destructive",
        title: t("disableTitle"),
      }))
    )
      return;
    setIsLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/2fa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: verificationCode }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(apiError(data, t("disableFailed")));

      addToast({ message: t("disabledSuccess"), type: "info" });
      setIsEnabled(false);
      setShowDisableForm(false);
      setVerificationCode("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setIsLoading(false);
    }
  };

  if (isEnabled === null) {
    return (
      <div className="flex items-center justify-center h-24">
        <Loader2 className="animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {isEnabled ? (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-8 w-8 text-green-500" />
            <div>
              <p className="font-semibold">{t("enabledTitle")}</p>
              <p className="text-sm text-muted-foreground">
                {t("enabledDesc")}
              </p>
            </div>
          </div>
          <button
            onClick={handleDisableClick}
            disabled={isLoading}
            className="px-4 py-2 bg-destructive text-destructive-foreground rounded-md hover:bg-destructive/90 text-sm font-semibold disabled:opacity-50"
          >
            {isLoading ? <Loader2 className="animate-spin" /> : t("disable")}
          </button>
          {showDisableForm && (
            <form onSubmit={handleDisableSubmit} className="mt-4 border-t pt-4">
              <p className="text-sm text-center mb-2">
                {t("disableCodePrompt")}
              </p>
              <div className="flex items-center justify-center gap-2">
                <input
                  type="text"
                  value={verificationCode}
                  onChange={(e) =>
                    setVerificationCode(e.target.value.replace(/\D/g, ""))
                  }
                  aria-label={t("disableCodePrompt")}
                  placeholder={t("codePlaceholder")}
                  maxLength={10}
                  autoFocus
                  className="w-48 text-center tracking-[0.5em] font-mono text-lg px-3 py-2 rounded-md border bg-transparent focus:ring-2 focus:ring-ring focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isLoading || !isCompleteCode(verificationCode)}
                  className="px-4 py-2 bg-destructive text-destructive-foreground rounded-md hover:bg-destructive/90 text-sm font-semibold disabled:opacity-50"
                >
                  {isLoading ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    t("disable")
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <div>
          <div className="flex items-center gap-3">
            <ShieldOff className="h-8 w-8 text-red-500" />
            <div>
              <p className="font-semibold">{t("disabledTitle")}</p>
              <p className="text-sm text-muted-foreground">
                {t("disabledDesc")}
              </p>
            </div>
          </div>

          <AnimatePresence>
            {!setup && (
              <motion.button
                key="enable-button"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                onClick={handleGenerate}
                disabled={isLoading}
                className="mt-4 px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 text-sm font-semibold disabled:opacity-50"
              >
                {isLoading ? <Loader2 className="animate-spin" /> : t("enable")}
              </motion.button>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {setup && (
              <motion.div
                key="verification-form"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-6 overflow-hidden"
              >
                <div className="border-t pt-4">
                  <p className="text-sm text-center mb-4">{t("scanQr")}</p>
                  <div className="flex justify-center p-4 bg-white rounded-lg max-w-[200px] mx-auto">
                    <Image
                      src={setup.qrCodeDataURL}
                      alt={t("qrAlt")}
                      width={180}
                      height={180}
                    />
                  </div>
                  <p className="text-sm text-center mt-4 text-muted-foreground">
                    {t("manualKey")}
                  </p>
                  <p className="text-center font-mono text-sm break-all select-all">
                    {setup.secret}
                  </p>
                  <p className="text-sm text-center mt-6 mb-2">
                    {t("recoveryCodes")}
                  </p>
                  <ul className="grid grid-cols-2 gap-x-6 gap-y-1 w-fit mx-auto font-mono text-sm select-all">
                    {setup.recoveryCodes.map((code) => (
                      <li key={code}>{code}</li>
                    ))}
                  </ul>
                  <p className="text-sm text-center my-4">{t("enterCode")}</p>
                  <form
                    onSubmit={handleVerify}
                    className="flex items-center justify-center gap-2"
                  >
                    <input
                      type="text"
                      value={verificationCode}
                      onChange={(e) =>
                        setVerificationCode(e.target.value.replace(/\D/g, ""))
                      }
                      placeholder={t("codePlaceholder")}
                      maxLength={6}
                      className="w-32 text-center tracking-[0.5em] font-mono text-lg px-3 py-2 rounded-md border bg-transparent focus:ring-2 focus:ring-ring focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isLoading || verificationCode.length !== 6}
                      className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 text-sm font-semibold disabled:opacity-50"
                    >
                      {isLoading ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        t("verify")
                      )}
                    </button>
                  </form>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
      {error && <p className="text-sm text-red-500 mt-2">{error}</p>}
    </div>
  );
}
