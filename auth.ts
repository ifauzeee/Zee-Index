import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { authLimiter } from "@/lib/ratelimit";
import { kv } from "@/lib/kv";
import { getPublicAppConfig } from "@/lib/app-config";
import { getTwoFactorState } from "@/lib/credentials";
import { resolveRole, verifyUserPassword } from "@/lib/user-management";
import { getSessionVersion } from "@/lib/session-version";
import { getClientIp } from "@/lib/client-ip";

import type { ActivityDetails } from "@/lib/activityLogger";

import type { NextAuthConfig } from "next-auth";
import type { JWT } from "next-auth/jwt";

async function setupTwoFactorForToken(email: string, token: JWT) {
  try {
    const { enabled } = await getTwoFactorState(email);
    token.twoFactorRequired = enabled;
    if (token.twoFactorRequired) {
      token.sessionId = crypto.randomUUID();
    }
  } catch (error) {
    // Fail closed: if we cannot verify 2FA state, require verification.
    logger.error(
      { err: error, email },
      "[Auth] Failed to read 2FA state; requiring 2FA verification",
    );
    token.twoFactorRequired = true;
    token.sessionId = token.sessionId || crypto.randomUUID();
  }
}

function generateGuestId(): string {
  return `guest_${Date.now()}_${crypto.randomUUID().replace(/-/g, "").substring(0, 12)}`;
}

type AuthAuditType = "LOGIN_SUCCESS" | "LOGIN_FAILURE" | "RATE_LIMITED";

function emitAuthActivity<T extends AuthAuditType>(
  type: T,
  details: ActivityDetails<T>,
): void {
  void import("@/lib/activityLogger")
    .then(({ logActivity }) => logActivity(type, details))
    .catch((error) => {
      logger.error({ err: error, type }, "[Auth] Failed to record auth event");
    });
}

const KNOWN_IP_TTL_S = 30 * 24 * 60 * 60;

/** Exported for unit tests of the callbacks and the credentials provider. */
export const authConfig: NextAuthConfig = {
  adapter: PrismaAdapter(db),
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      // Invited users already have a row, so Google has to link to it. Safe
      // because the signIn callback only accepts emails Google has verified.
      allowDangerousEmailAccountLinking: true,
      // Nothing reads the Google tokens, so do not store them.
      account: () => ({}),
    }),
    Credentials({
      id: "credentials",
      name: "Email & Password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        // Same rule as every other limiter: the right-most proxy hop, not the
        // client-controlled left-most X-Forwarded-For entry.
        const ip = req?.headers
          ? getClientIp(new Headers(req.headers))
          : "127.0.0.1";

        const ratelimitResult = await authLimiter.check(ip);
        if (!ratelimitResult.success) {
          emitAuthActivity("RATE_LIMITED", {
            userEmail:
              typeof credentials?.email === "string"
                ? credentials.email.toLowerCase().trim()
                : undefined,
            status: "blocked",
            metadata: {
              scope: "auth",
              identifier: ip,
            },
          });
          logger.warn({ ip }, "[Auth] Rate limit exceeded");
          throw new Error(
            "Too many login attempts. Please wait a moment and try again.",
          );
        }

        const email = (credentials?.email as string) ?? "";
        const password = (credentials?.password as string) ?? "";

        if (!email || !password) {
          emitAuthActivity("LOGIN_FAILURE", {
            userEmail:
              typeof email === "string"
                ? email.toLowerCase().trim()
                : undefined,
            status: "failure",
            metadata: {
              reason: "missing_credentials",
            },
          });
          logger.warn("[Auth] No credentials provided");
          return null;
        }

        // Per-account budget, so attempts spread over many IPs still stop.
        const normalizedLoginEmail = email.toLowerCase().trim();
        // An address that signed in before gets its own budget; otherwise
        // anyone who knows the email could keep its owner locked out.
        const knownIpKey = `login:known-ip:${normalizedLoginEmail}:${ip}`;
        const isKnownIp = await kv.get(knownIpKey).catch(() => null);
        const accountLimit = await authLimiter.check(
          isKnownIp
            ? `login:${normalizedLoginEmail}:${ip}`
            : `login:${normalizedLoginEmail}`,
        );
        if (!accountLimit.success) {
          emitAuthActivity("RATE_LIMITED", {
            userEmail: normalizedLoginEmail,
            status: "blocked",
            metadata: {
              scope: "auth-account",
              identifier: normalizedLoginEmail,
            },
          });
          logger.warn(
            { email: normalizedLoginEmail },
            "[Auth] Per-account login limit exceeded",
          );
          throw new Error(
            "Too many login attempts. Please wait a moment and try again.",
          );
        }

        try {
          const normalizedInputEmail = normalizedLoginEmail;
          const dbUser = await db.user.findUnique({
            where: { email: normalizedInputEmail },
          });

          const role = await resolveRole(normalizedInputEmail);
          const isPassValid = await verifyUserPassword(
            normalizedInputEmail,
            password,
          );

          if (isPassValid) {
            const currentUser =
              dbUser ??
              (await db.user.create({
                data: {
                  email: normalizedInputEmail,
                  role,
                  name: normalizedInputEmail.split("@")[0],
                },
              }));

            await kv
              .set(knownIpKey, true, { ex: KNOWN_IP_TTL_S })
              .catch((err: unknown) =>
                logger.warn({ err }, "[Auth] Failed to remember login address"),
              );
            emitAuthActivity("LOGIN_SUCCESS", {
              userEmail: normalizedInputEmail,
              userRole: role,
              status: "success",
            });
            logger.debug(
              { email: normalizedInputEmail, role },
              "[Auth] Success: Credentials match",
            );

            return {
              id: currentUser.id,
              name: currentUser.name || normalizedInputEmail.split("@")[0],
              email: normalizedInputEmail,
              role,
              isGuest: false,
            };
          }

          logger.warn(
            {
              role,
              email: normalizedInputEmail,
            },
            "[Auth] Failed: Invalid credentials",
          );
          emitAuthActivity("LOGIN_FAILURE", {
            userEmail: normalizedInputEmail,
            status: "failure",
            metadata: {
              reason:
                role === "ADMIN"
                  ? "invalid_password"
                  : "not_admin_or_invalid_credentials",
            },
          });
          return null;
        } catch (error) {
          emitAuthActivity("LOGIN_FAILURE", {
            userEmail: email ? email.toLowerCase().trim() : undefined,
            status: "failure",
            error: error instanceof Error ? error.message : "auth_exception",
            metadata: {
              reason: "auth_exception",
            },
          });
          logger.error({ err: error }, "[Auth] Exception in authorize");
          return null;
        }
      },
    }),
    Credentials({
      id: "guest",
      name: "Guest",
      credentials: {},
      async authorize() {
        try {
          const config = await getPublicAppConfig();
          if (config.disableGuestLogin) {
            return null;
          }
        } catch (error) {
          // The admin may have turned guests off; do not guess.
          logger.error({ err: error }, "[Auth] Guest config check failed");
          return null;
        }

        const guestId = generateGuestId();
        return {
          id: guestId,
          name: "Guest User",
          email: `${guestId}@guest.local`,
          role: "GUEST",
          isGuest: true,
        };
      },
    }),
  ],
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    signIn({ account, profile }) {
      return account?.provider !== "google" || profile?.email_verified === true;
    },
    async jwt({ token, profile, user, trigger, session }) {
      if (
        trigger === "update" &&
        session?.twoFactorVerified &&
        token.sessionId
      ) {
        try {
          const passed = await kv.get(`2fa_passed:${token.sessionId}`);
          if (passed) {
            token.twoFactorRequired = false;
            await kv.del(`2fa_passed:${token.sessionId}`);
          }
        } catch (err) {
          logger.error({ err }, "[Auth] Error verifying 2fa_passed flag");
        }
      }

      logger.debug(
        { hasUser: !!user, hasProfile: !!profile, email: token.email },
        "[Auth] JWT Callback Start",
      );
      if (user && user.isGuest) {
        token.id = `guest_${Date.now()}`;
        token.name = user.name;
        token.email = user.email;
        token.role = user.role;
        token.isGuest = true;
      } else if (user && user.email) {
        token.id = user.id;
        token.name = user.name;
        token.email = user.email;
        token.isGuest = false;

        try {
          const targetRole = await resolveRole(user.email);
          token.role = targetRole;

          const normalizedUserEmail = user.email.toLowerCase().trim();
          const dbUser = await db.user.findUnique({
            where: { email: normalizedUserEmail },
          });

          if (dbUser && dbUser.role !== targetRole) {
            await db.user.update({
              where: { email: normalizedUserEmail },
              data: { role: targetRole },
            });
          }
        } catch (err) {
          logger.error(
            { err, email: user.email },
            "[Auth] Error in JWT callback resolving role",
          );
        }

        await setupTwoFactorForToken(user.email.toLowerCase().trim(), token);
        token.sessionVersion = (await getSessionVersion(user.email)) ?? 0;
      } else if (profile?.email && !token.email) {
        token.email = profile.email;

        const normalizedProfileEmail = profile.email.toLowerCase().trim();
        try {
          let dbUser = await db.user.findUnique({
            where: { email: normalizedProfileEmail },
          });

          if (!dbUser) {
            dbUser = await db.user.create({
              data: {
                email: normalizedProfileEmail,
                name: profile.name || normalizedProfileEmail.split("@")[0],
                role: "USER",
              },
            });
          }

          const targetRole = await resolveRole(normalizedProfileEmail);
          token.role = targetRole;

          if (dbUser.role !== targetRole) {
            await db.user.update({
              where: { email: normalizedProfileEmail },
              data: { role: targetRole },
            });
          }
        } catch (err) {
          logger.error(
            { err, email: normalizedProfileEmail },
            "[Auth] Error in JWT callback for profile",
          );
        }

        await setupTwoFactorForToken(normalizedProfileEmail, token);
        token.sessionVersion =
          (await getSessionVersion(normalizedProfileEmail)) ?? 0;
      } else if (!token.isGuest && token.email) {
        // Every later request: a JWT cannot be deleted, so drop it once the
        // user's sessions were revoked (role, password or 2FA change) or the
        // user no longer exists (Z2-06).
        try {
          const currentVersion = await getSessionVersion(token.email);
          if (
            currentVersion === null ||
            currentVersion !== (token.sessionVersion ?? 0)
          ) {
            logger.debug(
              { email: token.email },
              "[Auth] Session revoked; signing out",
            );
            return null;
          }
        } catch (err) {
          // A database blip must not sign everyone out.
          logger.warn(
            { err, email: token.email },
            "[Auth] Could not verify session version",
          );
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.role = token.role || "USER";
        session.user.email = (token.email as string) ?? "";
        session.user.isGuest = !!token.isGuest;
        if (token.isGuest) {
          session.user.name = "Guest User";
        }
        session.user.twoFactorRequired = !!token.twoFactorRequired;
      }
      return session;
    },
  },
  session: {
    strategy: "jwt",
    // Idle sessions end after a week instead of NextAuth's 30-day default;
    // active ones are re-issued at most daily and keep sliding forward.
    maxAge: 7 * 24 * 60 * 60,
    updateAge: 24 * 60 * 60,
  },
  cookies: {
    csrfToken: {
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NEXTAUTH_URL?.startsWith("https://") ?? false,
      },
    },
    callbackUrl: {
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NEXTAUTH_URL?.startsWith("https://") ?? false,
      },
    },
    sessionToken: {
      name: `authjs.session-token`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NEXTAUTH_URL?.startsWith("https://") ?? false,
      },
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
  trustHost: true,
};

export const { handlers, signIn, signOut, auth } = NextAuth(authConfig);
