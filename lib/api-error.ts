import { NextResponse } from "next/server";
import en from "@/messages/en.json";

export type ApiErrorCode = keyof typeof en.ApiErrors;

/**
 * An error the caller can act on: English text for API clients and a stable
 * `code`, which the UI translates with the same key (`hooks/useApiError.ts`).
 */
export function apiError(code: ApiErrorCode, status: number) {
  return NextResponse.json({ error: en.ApiErrors[code], code }, { status });
}
