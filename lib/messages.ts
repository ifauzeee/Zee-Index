import en from "@/messages/en.json";
import id from "@/messages/id.json";
import zhTW from "@/messages/zh-TW.json";
import { DEFAULT_LOCALE, isLocale, type AppLocale } from "@/lib/i18n-config";

const MESSAGES: Record<AppLocale, typeof en> = { en, id, "zh-TW": zhTW };

/** Messages for code that runs outside next-intl; unknown locales get English. */
export function messagesFor(locale: string | null | undefined): typeof en {
  return MESSAGES[locale && isLocale(locale) ? locale : DEFAULT_LOCALE];
}
