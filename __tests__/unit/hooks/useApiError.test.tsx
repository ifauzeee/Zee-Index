import { renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { useApiError } from "@/hooks/useApiError";
import id from "@/messages/id.json";

function wrapper({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="id" messages={id}>
      {children}
    </NextIntlClientProvider>
  );
}

describe("useApiError", () => {
  it("translates a known code and falls back for the rest", () => {
    const { result } = renderHook(() => useApiError(), { wrapper });

    expect(result.current({ code: "SHARE_NOT_FOUND" }, "Gagal")).toBe(
      "Tautan berbagi tidak ditemukan.",
    );
    expect(result.current({ code: "NEW_CODE" }, "Gagal")).toBe("Gagal");
    expect(result.current(null, "Gagal")).toBe("Gagal");
  });
});
