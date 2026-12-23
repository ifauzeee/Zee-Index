import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { checkAuth, handleAuthRedirect } from "@/lib/auth-check";
import { getRootFolderId } from "@/lib/config";
import { logger } from "@/lib/logger";
import { findActiveShareLink, readShareTokenId } from "@/lib/share-grant";

type IntlMiddleware = (request: NextRequest) => Response | Promise<Response>;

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
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("error", "ShareLinkExpired");
    loginUrl.searchParams.set("callbackUrl", url.toString());
    return NextResponse.redirect(loginUrl);
  }
}

export async function validateFolderToken(
  request: NextRequest,
  currentFolderId: string,
  isApi: boolean,
  intlMiddleware: IntlMiddleware,
) {
  const folderToken = request.cookies.get(
    `folder_token_${currentFolderId}`,
  )?.value;
  if (!folderToken) return null;

  try {
    const secret = new TextEncoder().encode(process.env.SHARE_SECRET_KEY!);
    const { payload } = await jwtVerify(folderToken, secret);

    if (payload.folderId === currentFolderId) {
      const response = isApi
        ? NextResponse.next()
        : await intlMiddleware(request);
      response.headers.set("x-folder-authorized", "true");
      return response;
    }
  } catch (error) {
    logger.error({ err: error }, "Folder token validation failed");
  }
  return null;
}

export async function handleFindPath(request: NextRequest) {
  const fileId = request.nextUrl.searchParams.get("id");
  if (!fileId) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  try {
    const { getAccessToken } = await import("@/lib/drive/auth");
    const { fetchMetadata } = await import("@/lib/drive/fetchers");

    const accessToken = await getAccessToken();
    let file = await fetchMetadata(fileId, accessToken);

    if (!file || file.trashed) {
      return NextResponse.redirect(new URL("/", request.url));
    }

    if (
      file.mimeType === "application/vnd.google-apps.shortcut" &&
      file.shortcutDetails?.targetId
    ) {
      const targetToken = await getAccessToken();
      const targetFile = await fetchMetadata(
        file.shortcutDetails.targetId,
        targetToken,
      );
      if (targetFile) file = targetFile;
    }

    let destinationPath = "";
    if (file.mimeType === "application/vnd.google-apps.folder") {
      destinationPath = `/folder/${file.id}`;
    } else {
      const rootFolderId = (await getRootFolderId()) || "root";
      const parentId =
        file.parents && file.parents.length > 0
          ? file.parents[0]
          : rootFolderId;
      const slug = encodeURIComponent(
        (file.name || "view").replace(/\s+/g, "-").toLowerCase(),
      );
      destinationPath = `/folder/${parentId}/file/${file.id}/${slug}`;
    }

    const destinationUrl = new URL(destinationPath, request.url);
    if (request.nextUrl.searchParams.get("view") === "true") {
      destinationUrl.searchParams.set("view", "true");
    }
    return NextResponse.redirect(destinationUrl);
  } catch (error) {
    logger.error({ err: error }, "Middleware findpath error");
    return NextResponse.redirect(new URL("/", request.url));
  }
}
