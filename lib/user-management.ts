import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { kv } from "@/lib/kv";
import { logger } from "@/lib/logger";
import { REDIS_KEYS } from "@/lib/constants";
import { getPasswordHash, setPasswordHash } from "@/lib/credentials";
import { revokeSessions } from "@/lib/session-version";
import { constantTimeEqual } from "@/lib/security";

export type UserRole = "ADMIN" | "EDITOR" | "USER";

export interface ManagedUser {
  email: string;
  role: UserRole;
  hasPassword: boolean;
  name?: string | null;
}

export async function setUserPassword(
  email: string,
  password: string,
): Promise<void> {
  const hash = await bcrypt.hash(password, 10);
  await setPasswordHash(email, hash);
}

export function normalizeAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) =>
      e
        .trim()
        .toLowerCase()
        .replace(/^["']|["']$/g, ""),
    )
    .filter(Boolean);
}

/** Everyone to notify: the env allowlist and the admins added in the panel. */
export async function listAdminEmails(): Promise<string[]> {
  let added: string[] = [];
  try {
    added = await kv.smembers(REDIS_KEYS.ADMIN_USERS);
  } catch (err) {
    logger.warn({ err }, "[Users] Failed to read the admin list from KV");
  }
  return [
    ...new Set([
      ...normalizeAdminEmails(),
      ...added.map((email) => email.toLowerCase()),
    ]),
  ];
}

/** Highest role from the env allowlist, Postgres and the Redis role sets. */
export async function resolveRole(email: string): Promise<UserRole> {
  const normalized = email.toLowerCase().trim();
  const [dbUser, isRedisAdmin, isRedisEditor] = await Promise.all([
    db.user.findUnique({ where: { email: normalized } }),
    kv.sismember(REDIS_KEYS.ADMIN_USERS, normalized),
    kv.sismember(REDIS_KEYS.ADMIN_EDITORS, normalized),
  ]);

  if (
    dbUser?.role === "ADMIN" ||
    isRedisAdmin === 1 ||
    normalizeAdminEmails().includes(normalized)
  ) {
    return "ADMIN";
  }
  return dbUser?.role === "EDITOR" || isRedisEditor === 1 ? "EDITOR" : "USER";
}

// Hash of a random value nobody knows, with the cost real passwords use.
const DUMMY_HASH =
  "$2b$10$Gvfek0fOzroYHNLjWvMXSeFkQKM22QhDcsrTvwGqPiY0gL2nasgru";

function readEnvSecret(name: string): string {
  return (process.env[name] || "").trim().replace(/^["']|["']$/g, "");
}

/**
 * Check a password. An account that has its own password only accepts that
 * one: the shared env password stops working for it, so changing a leaked
 * password really closes the hole.
 */
export async function verifyUserPassword(
  email: string,
  password: string,
): Promise<boolean> {
  const normalized = email.toLowerCase().trim();
  const ownHash = await getPasswordHash(normalized);
  const usesEnvPassword =
    !ownHash && normalizeAdminEmails().includes(normalized);
  const hash =
    ownHash || (usesEnvPassword ? readEnvSecret("ADMIN_PASSWORD_HASH") : "");

  // Always hash once, so the response time does not tell whether the email
  // has an account.
  const matches = await bcrypt.compare(password, hash || DUMMY_HASH);
  if (hash) return matches;

  const envPassword = usesEnvPassword ? readEnvSecret("ADMIN_PASSWORD") : "";
  return !!envPassword && constantTimeEqual(password, envPassword);
}

export async function hasUserPassword(email: string): Promise<boolean> {
  return !!(await getPasswordHash(email));
}

export async function upsertUser(
  email: string,
  role: UserRole,
  password?: string,
): Promise<ManagedUser> {
  const normalized = email.toLowerCase().trim();
  await db.user.upsert({
    where: { email: normalized },
    create: { email: normalized, role, name: normalized.split("@")[0] },
    update: { role },
  });
  // The role lives in the JWT; end existing sessions so it takes effect now.
  await revokeSessions(normalized);
  if (password) await setUserPassword(normalized, password);

  return {
    email: normalized,
    role,
    hasPassword: password ? true : await hasUserPassword(normalized),
    name: normalized.split("@")[0],
  };
}

export async function changeOwnPassword(
  email: string,
  currentPassword: string,
  nextPassword: string,
): Promise<void> {
  const normalized = email.toLowerCase().trim();
  const valid = await verifyUserPassword(normalized, currentPassword);
  if (!valid) {
    throw new Error("CURRENT_PASSWORD_INVALID");
  }
  await setUserPassword(normalized, nextPassword);
}
