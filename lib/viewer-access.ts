import type { Session } from "next-auth";
import { cookies } from "next/headers";
import { collectAccessTokens } from "@/lib/auth";
import { isAccessRestricted } from "@/lib/securityUtils";

/**
 * Access check for the current visitor, for server code that looks items up
 * by id. Reads the unlock cookies once, so one check can serve a whole list.
 */
export async function getViewerRestriction(
  session: Session | null,
): Promise<(id: string) => Promise<boolean>> {
  if (session?.user?.role === "ADMIN") return async () => false;

  const tokens = await collectAccessTokens((await cookies()).getAll());
  return (id) => isAccessRestricted(id, tokens, session?.user?.email);
}
