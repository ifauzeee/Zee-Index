import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { ShareTokenPayload } from "@/lib/store/types";
import { logger } from "@/lib/logger";

// Longer delays overflow a 32-bit integer and make setTimeout fire at once.
const MAX_TIMEOUT_MS = 2_147_483_647;

/** Sends the visitor to the login page when the share link expires. */
export function useShareExpiryRedirect(shareToken: string | null) {
  const router = useRouter();

  useEffect(() => {
    if (!shareToken) return;

    try {
      const [, payloadBase64] = shareToken.split(".");
      if (!payloadBase64) return;

      const base64 = payloadBase64.replace(/-/g, "+").replace(/_/g, "/");
      const jsonPayload = decodeURIComponent(
        atob(base64)
          .split("")
          .map((char) => {
            return "%" + ("00" + char.charCodeAt(0).toString(16)).slice(-2);
          })
          .join(""),
      );
      const payload = JSON.parse(jsonPayload) as ShareTokenPayload;

      if (!payload.exp) {
        return;
      }

      const handleRedirect = () => {
        const currentUrl = new URL(window.location.href);
        currentUrl.searchParams.delete("share_token");
        router.push(
          `/login?error=ShareLinkExpired&callbackUrl=${encodeURIComponent(
            currentUrl.pathname + currentUrl.search,
          )}`,
        );
      };

      const timeLeft = payload.exp * 1000 - Date.now();
      if (timeLeft <= 0) {
        handleRedirect();
        return;
      }

      const delay = timeLeft + 500;
      // No page stays open for 24 days; the server rejects expired links too.
      if (delay > MAX_TIMEOUT_MS) return;

      const timeoutId = setTimeout(handleRedirect, delay);
      return () => clearTimeout(timeoutId);
    } catch (error) {
      logger.error({ err: error }, "[ShareExpiry] Auto-redirect timer error");
    }
  }, [shareToken, router]);
}
