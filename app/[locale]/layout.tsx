import "@/lib/env";
import type { Metadata, Viewport } from "next";
import { Providers } from "../providers";
import "./(main)/globals.css";
import GlobalBranding from "@/components/layout/GlobalBranding";
import PageViewTracker from "@/components/features/PageViewTracker";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { notFound } from "next/navigation";
import NextTopLoader from "nextjs-toploader";
import { headers } from "next/headers";
import { isLocale } from "@/lib/i18n-config";
import { DEFAULT_APP_CONFIG, getPublicAppConfig } from "@/lib/app-config";
import { logger } from "@/lib/logger";

export const preferredRegion = "sin1";

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

const baseMetadata: Metadata = {
  metadataBase: new URL(process.env.NEXTAUTH_URL || "http://localhost:3000"),
  title: {
    default: "Zee Index - Google Drive Index",
    template: "%s | Zee Index",
  },
  description:
    "A modern, fast, and feature-rich Google Drive indexer built with Next.js. Stream, manage, and share your files effortlessly.",
  applicationName: "Zee Index",
  // ⛔ DO NOT REMOVE / ALTER THIS ATTRIBUTION — REQUIRED BY LICENSE.
  // LICENSE (GNU AGPL-3.0 + additional terms under Section 7) mandates a
  // visible attribution on all user-facing pages:
  //   "© 2025-2026 All rights reserved - Muhammad Ibnu Fauzi"
  // This notice cannot be removed or altered. Changing it breaches the license.
  authors: [
    { name: "Muhammad Ibnu Fauzi", url: "https://ifauzeee.vercel.app" },
  ],
  generator: "Next.js",
  keywords: ["Google Drive", "Index", "File Manager", "Streaming", "Next.js"],
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Zee Index",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "/",
    siteName: "Zee Index",
    title: "Zee Index - Ultimate Google Drive Manager",
    description:
      "Transform your Google Drive into a professional portfolio website, media gallery, or file repository.",
    images: [
      {
        url: "https://cdn-icons-png.freepik.com/512/2991/2991248.png",
        width: 512,
        height: 512,
        alt: "Zee Index Logo",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "Zee Index",
    description: "Your Google Drive, Supercharged.",
    images: ["https://cdn-icons-png.freepik.com/512/2991/2991248.png"],
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
  formatDetection: {
    telephone: false,
  },
};

export async function generateMetadata(): Promise<Metadata> {
  try {
    const { appName } = await getPublicAppConfig();
    if (appName === DEFAULT_APP_CONFIG.appName) return baseMetadata;
    return {
      ...baseMetadata,
      title: { default: appName, template: `%s | ${appName}` },
    };
  } catch (err) {
    logger.warn({ err }, "[Layout] App name unavailable, using the default");
    return baseMetadata;
  }
}

export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) {
    notFound();
  }

  const messages = await getMessages();
  const nonce = (await headers()).get("x-nonce") || undefined;

  return (
    <html lang={locale} suppressHydrationWarning>
      <head />
      <body>
        <NextIntlClientProvider messages={messages}>
          <Providers nonce={nonce}>
            <NextTopLoader
              color="#3b82f6"
              initialPosition={0.08}
              crawlSpeed={200}
              height={3}
              crawl={false}
              showSpinner={false}
              easing="ease"
              speed={200}
              shadow="0 0 10px #3b82f6,0 0 5px #3b82f6"
              zIndex={9999}
            />
            <GlobalBranding />
            <PageViewTracker />
            {children}
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
