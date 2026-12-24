// eslint-disable-next-line no-restricted-imports
import { usePathname } from "next/navigation";
import { stripLocaleFromPathname } from "@/lib/i18n-config";

/** The current path without its language prefix: "/en/admin" is "/admin". */
export function useAppPathname(): string {
  return stripLocaleFromPathname(usePathname() ?? "");
}
