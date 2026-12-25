import { notFound } from "next/navigation";
import { getRequestConfig } from "next-intl/server";
import { isLocale } from "@/lib/i18n-config";

export default getRequestConfig(async ({ requestLocale }) => {
  const locale = await requestLocale;

  if (!locale || !isLocale(locale)) {
    notFound();
  }

  return {
    locale,
    // Without this, next-intl formats dates in the server timezone (UTC),
    // so activity logs showed times 7 hours behind WIB.
    timeZone: "Asia/Jakarta",
    messages: (await import(`./messages/${locale}.json`)).default,
  };
});
