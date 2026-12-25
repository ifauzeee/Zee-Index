"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { DEFAULT_LOCALE, LOCALES, isLocale } from "@/lib/i18n-config";
import { messagesFor } from "@/lib/messages";
import { logger } from "@/lib/logger";

function currentLocale() {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  // The language switcher stores the choice in NEXT_LOCALE; it wins over
  // the path prefix, which can lag behind the UI language.
  const fromCookie = document.cookie
    .split("; ")
    .find((row) => row.startsWith("NEXT_LOCALE="))
    ?.split("=")[1];
  if (fromCookie && isLocale(fromCookie)) return fromCookie;
  const fromPath = window.location.pathname.split("/")[1];
  if (isLocale(fromPath)) return fromPath;
  const language = navigator.language.slice(0, 2);
  return (
    LOCALES.find((locale) => locale.startsWith(language)) ?? DEFAULT_LOCALE
  );
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // This replaces the root layout, so there is no next-intl provider.
  const locale = currentLocale();
  const messages = messagesFor(locale).GlobalError;

  useEffect(() => {
    logger.error({ err: error }, "[GlobalError] Unhandled error");
  }, [error]);

  return (
    <html lang={locale}>
      <body className="bg-background text-foreground min-h-screen flex items-center justify-center p-4">
        <div className="max-w-md w-full space-y-6 text-center">
          <div className="flex justify-center">
            <div className="p-4 rounded-full bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400">
              <AlertTriangle className="w-12 h-12" />
            </div>
          </div>

          <h1 className="text-3xl font-bold tracking-tighter sm:text-4xl">
            {messages.title}
          </h1>

          <p className="text-muted-foreground">{messages.message}</p>

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              onClick={() => reset()}
              className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-8 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            >
              {messages.tryAgain}
            </button>
            <Link
              href="/"
              className="inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-8 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            >
              {messages.backHome}
            </Link>
          </div>

          {error.digest && (
            <p className="text-xs text-muted-foreground mt-4">
              {messages.errorId}: {error.digest}
            </p>
          )}
        </div>
      </body>
    </html>
  );
}
