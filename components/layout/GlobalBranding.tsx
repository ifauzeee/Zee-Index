"use client";

import { useEffect } from "react";
import { hexToHsl } from "@/lib/utils";
import { usePublicConfig } from "@/hooks/useConfig";

export default function GlobalBranding() {
  const { primaryColor, faviconUrl } = usePublicConfig();

  useEffect(() => {
    if (primaryColor) {
      const hsl = hexToHsl(primaryColor);
      document.documentElement.style.setProperty("--primary", hsl);
      document.documentElement.style.setProperty("--ring", hsl);
    } else {
      document.documentElement.style.removeProperty("--primary");
      document.documentElement.style.removeProperty("--ring");
    }

    if (faviconUrl) {
      let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.getElementsByTagName("head")[0].appendChild(link);
      }
      link.href = faviconUrl;
    }
  }, [primaryColor, faviconUrl]);

  return null;
}
