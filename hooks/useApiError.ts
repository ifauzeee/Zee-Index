import { useCallback } from "react";
import { useTranslations } from "next-intl";
import type { ApiErrorCode } from "@/lib/api-error";

/**
 * Turns an API error body into text in the user's language: the translation
 * of its `code`, or `fallback` for errors without a (known) code.
 */
export function useApiError() {
  const t = useTranslations("ApiErrors");
  return useCallback(
    (body: { code?: unknown } | null | undefined, fallback: string) => {
      const code = body?.code as ApiErrorCode | undefined;
      return code && t.has(code) ? t(code) : fallback;
    },
    [t],
  );
}
