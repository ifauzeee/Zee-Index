import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { checkAuth, handleAuthRedirect } from "@/lib/auth-check";
import { findActiveShareLink, readShareTokenId } from "@/lib/share-grant";
import { getServerBaseUrl } from "@/lib/base-url";

export async function validateDownloadTokenSignature(
  request: NextRequest,
): Promise<Response | null> {
  const { searchParams } = request.nextUrl;
  const shareToken = searchParams.get("share_token");
  const accessTokenParam = searchParams.get("access_token");
  // An API key is not a folder token; it was already checked in proxy.ts.
  const authHeader =
    request.headers.get("x-auth-method") === "api-key"
      ? null
      : request.headers.get("Authorization");
  const token = authHeader?.split(" ")[1] || accessTokenParam;

  const shareSecretKey = process.env.SHARE_SECRET_KEY;

  // Whether the link is still active is decided by the download service.
  if (shareToken && !(await readShareTokenId(shareToken))) {
    return NextResponse.json(
      { error: "Invalid share token signature" },
      { status: 401 },
    );
  }

  if (token) {
    if (!shareSecretKey || shareSecretKey.length < 32) {
      return NextResponse.json(
        { error: "Invalid access token signature" },
        { status: 401 },
      );
    }
    try {
      const secret = new TextEncoder().encode(shareSecretKey);
      await jwtVerify(token, secret);
    } catch {
      return NextResponse.json(
        { error: "Invalid access token signature" },
        { status: 401 },
      );
    }
  }

  return null;
}

export async function validateShareToken(
  request: NextRequest,
  shareToken: string,
  pathname: string,
  isApi: boolean,
): Promise<Response | null> {
  try {
    const link = await findActiveShareLink(shareToken);
    if (!link.ok) throw new Error(`share link ${link.reason}`);

    if (link.record.loginRequired) {
      const { isAuthenticated, isGuest } = await checkAuth(
        request,
        process.env.NEXTAUTH_SECRET,
      );
      if (!isAuthenticated || isGuest) {
        return handleAuthRedirect(request, pathname, "GuestAccessDenied");
      }
    }

    // A valid share token grants nothing on its own: return null so the
    // request continues through the normal auth, 2FA, and folder checks.
    return null;
  } catch {
    if (isApi) {
      return NextResponse.json({ error: "ShareLinkExpired" }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.searchParams.delete("share_token");
    const loginUrl = new URL("/login", getServerBaseUrl(request.url));
    loginUrl.searchParams.set("error", "ShareLinkExpired");
    loginUrl.searchParams.set("callbackUrl", url.toString());
    return NextResponse.redirect(loginUrl);
  }
}
