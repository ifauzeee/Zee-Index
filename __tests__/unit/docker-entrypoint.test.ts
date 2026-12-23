// @vitest-environment node
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const hasShell = spawnSync("sh", ["-c", "exit 0"]).status === 0;

/** Runs the entrypoint with the database tools replaced by shell functions. */
function start(databaseUrl: string, pgIsReady = "return 0") {
  const script = `
    pg_isready() { echo "pg_isready $*"; ${pgIsReady}; }
    psql() { echo 1; }
    prisma() { echo "prisma $*"; }
    sleep() { :; }
    set -- echo STARTED
    . scripts/docker-entrypoint.sh
  `;
  return spawnSync("sh", ["-c", script], {
    encoding: "utf8",
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
}

describe.skipIf(!hasShell)("docker-entrypoint.sh", () => {
  it.each(["secret", "p%40ss%2Fword"])(
    "migrates and starts the app with password %s",
    (password) => {
      const { status, stdout } = start(
        `postgresql://postgres:${password}@postgres:5432/zee?schema=public`,
      );

      expect(status).toBe(0);
      expect(stdout).toContain(
        `pg_isready -d postgresql://postgres:${password}@postgres:5432/postgres\n`,
      );
      expect(stdout).toMatch(/prisma migrate deploy\nSTARTED\n$/);
    },
  );

  it.each(["p@ss", "p/ss", "p?ss", "p#ss", "p%ss"])(
    "explains that password %s breaks the URL",
    (password) => {
      const { status, stdout, stderr } = start(
        `postgresql://postgres:${password}@postgres:5432/zee?schema=public`,
      );

      expect(status).toBe(1);
      expect(stderr).toContain("DATABASE_URL is not valid");
      expect(stdout).not.toContain("STARTED");
    },
  );

  it("gives up when the database never answers", () => {
    const { status, stdout, stderr } = start(
      "postgresql://postgres:secret@postgres:5432/zee",
      "return 2",
    );

    expect(status).toBe(1);
    expect(stderr).toContain("did not answer after 60 attempts");
    expect(stdout.match(/pg_isready -d/g)).toHaveLength(60);
  });
});
