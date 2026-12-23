import type { MetadataRoute } from "next";
import { isIndexingAllowed } from "@/lib/seo";

// Read the switch when the file is requested, not when the image is built.
export const dynamic = "force-dynamic";

// These fetch a page only to draw the preview of a link somebody posted.
const LINK_PREVIEW_BOTS = ["Twitterbot", "facebookexternalhit", "LinkedInBot"];

export default function robots(): MetadataRoute.Robots {
  if (!isIndexingAllowed()) {
    return {
      rules: [
        { userAgent: LINK_PREVIEW_BOTS, allow: "/" },
        { userAgent: "*", disallow: "/" },
      ],
    };
  }
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/api/og"],
      disallow: [
        "/api/",
        "/*/admin",
        "/*/share/",
        "/*/request/",
        "/*?*share_token=",
      ],
    },
  };
}
