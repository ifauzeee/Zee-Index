import { logger } from "@/lib/logger";
import { kv } from "@/lib/kv";
import { db } from "@/lib/db";
import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { REDIS_KEYS } from "@/lib/constants";
import { z } from "zod";
import { revokeSessions } from "@/lib/session-version";

const emailSchema = z.object({
  email: z
    .string()
    .email("Invalid email format")
    .transform((v) => v.toLowerCase().trim()),
});

function isEnvAdmin(email: string): boolean {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((value) =>
      value
        .trim()
        .toLowerCase()
        .replace(/^["']|["']$/g, ""),
    )
    .filter(Boolean)
    .includes(email);
}

async function isExistingAdmin(email: string): Promise<boolean> {
  const [redisAdmin, dbUser] = await Promise.all([
    kv.sismember(REDIS_KEYS.ADMIN_USERS, email),
    db.user.findUnique({
      where: { email },
      select: { role: true },
    }),
  ]);

  return isEnvAdmin(email) || redisAdmin === 1 || dbUser?.role === "ADMIN";
}

async function upsertUserRole(
  email: string,
  role: "ADMIN" | "EDITOR" | "USER",
) {
  await db.user.upsert({
    where: { email },
    create: { email, role, name: email.split("@")[0] },
    update: { role },
  });
  // The role lives in the JWT; end existing sessions so it takes effect now.
  await revokeSessions(email);
}

interface RoleRouteConfig {
  redisKey: "ADMIN_USERS" | "ADMIN_EDITORS";
  dbRole: "ADMIN" | "EDITOR";
  label: "Admin" | "Editor";
}

export function createRoleRoute({ redisKey, dbRole, label }: RoleRouteConfig) {
  const plural = `${label}s`.toLowerCase();

  const GET = createAdminRoute(async () => {
    try {
      const [redisUsers, dbUsers] = await Promise.all([
        kv.smembers(REDIS_KEYS[redisKey]),
        db.user.findMany({
          where: { role: dbRole },
          select: { email: true },
        }),
      ]);

      const emails = new Set<string>([
        ...(redisUsers || []).map((e) => e.toLowerCase().trim()),
        ...dbUsers
          .map((u) => u.email?.toLowerCase().trim())
          .filter((e): e is string => !!e),
      ]);

      return NextResponse.json([...emails]);
    } catch (error) {
      logger.error({ err: error }, `${label} users fetch error`);
      return NextResponse.json(
        { error: `Failed to fetch ${plural}` },
        { status: 500 },
      );
    }
  });

  const POST = createAdminRoute(
    async ({ body }) => {
      try {
        const { email } = body;
        // Do not demote existing admins when adding a lower role. An admin
        // can come from the env allowlist or Postgres as well as Redis.
        const isAdmin = dbRole === "EDITOR" && (await isExistingAdmin(email));
        await kv.sadd(REDIS_KEYS[redisKey], email);
        if (dbRole === "ADMIN" || !isAdmin) {
          await upsertUserRole(email, dbRole);
        }
        return NextResponse.json({ message: `${label} added`, email });
      } catch (error) {
        logger.error({ err: error }, `${label} add error`);
        return NextResponse.json(
          { error: `Failed to add ${label.toLowerCase()}` },
          { status: 500 },
        );
      }
    },
    { bodySchema: emailSchema },
  );

  const DELETE = createAdminRoute(
    async ({ body }) => {
      try {
        const { email } = body;
        await kv.srem(REDIS_KEYS[redisKey], email);
        // Removing an editor must not demote someone who is still an admin
        // through the env allowlist, Redis, or Postgres.
        const keepAdmin = dbRole === "EDITOR" && (await isExistingAdmin(email));
        if (!keepAdmin) {
          const isAdmin = await kv.sismember(REDIS_KEYS.ADMIN_USERS, email);
          if (isAdmin !== 1) {
            const isEditor = await kv.sismember(
              REDIS_KEYS.ADMIN_EDITORS,
              email,
            );
            await upsertUserRole(
              email,
              dbRole === "ADMIN" && isEditor === 1 ? "EDITOR" : "USER",
            );
          }
        }
        return NextResponse.json({ message: `${label} removed`, email });
      } catch (error) {
        logger.error({ err: error }, `${label} remove error`);
        return NextResponse.json(
          { error: `Failed to remove ${label.toLowerCase()}` },
          { status: 500 },
        );
      }
    },
    { bodySchema: emailSchema },
  );

  return { GET, POST, DELETE };
}
