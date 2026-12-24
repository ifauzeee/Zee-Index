import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import type { JWT } from "next-auth/jwt";
import { getServerBaseUrl } from "@/lib/base-url";

interface MiddlewareAuthResult {
  isAuthenticated: boolean;
  isGuest: boolean;
  is2FARequired: boolean;
  token: JWT | null;
}

export async function checkAuth(
  request: NextRequest,
  secret: string | undefined,
): Promise<MiddlewareAuthResult> {
  const token = await getToken({
    req: request,
    secret,
    cookieName: "authjs.session-token",
    secureCookie: process.env.NEXTAUTH_URL?.startsWith("https://") ?? false,
  });

  if (!token) {
    return {
      isAuthenticated: false,
      isGuest: false,
      is2FARequired: false,
      token: null,
    };
  }

  return {
    isAuthenticated: true,
    isGuest: !!token.isGuest,
    is2FARequired: !!token.twoFactorRequired,
    token,
  };
}

export function handleAuthRedirect(
  request: NextRequest,
  pathname: string,
  error?: string,
) {
  if (pathname.startsWith("/api")) {
    return NextResponse.json(
      { error: error || "Unauthorized" },
      { status: 401 },
    );
  }

  const loginUrl = new URL("/login", getServerBaseUrl(request.url));
  loginUrl.searchParams.set(
    "callbackUrl",
    `${pathname}${request.nextUrl.search}`,
  );
  if (error) {
    loginUrl.searchParams.set("error", error);
  }
  return NextResponse.redirect(loginUrl);
}
