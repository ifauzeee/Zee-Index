import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateOnStartup } from "@/lib/env";

const exit = vi.spyOn(process, "exit").mockImplementation((() => {
  throw new Error("exit");
}) as never);

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("SKIP_ENV_VALIDATION", "");
  vi.stubEnv("NEXT_PHASE", "");
  vi.stubEnv("NEXTAUTH_SECRET", "a".repeat(32));
  vi.stubEnv("SHARE_SECRET_KEY", "b".repeat(32));
  vi.stubEnv("NEXTAUTH_URL", "https://files.example.com");
  vi.stubEnv("ADMIN_EMAILS", "admin@example.com");
  vi.stubEnv("ADMIN_PASSWORD", "a-password-of-my-own");
  vi.stubEnv("CRON_SECRET", "a-cron-secret-of-my-own");
  vi.stubEnv("DATABASE_URL", "postgresql://u:p@db:5432/zee");
});
afterEach(() => vi.unstubAllEnvs());

it("starts with values the operator chose", () => {
  expect(validateOnStartup().ADMIN_PASSWORD).toBe("a-password-of-my-own");
});

it.each([
  ["ADMIN_PASSWORD", "your-secure-password"],
  ["CRON_SECRET", "generate-random-string-for-cron-protection"],
])("refuses to start with the published example %s", (name, value) => {
  vi.stubEnv(name, value);

  expect(() => validateOnStartup()).toThrow("exit");
  expect(exit).toHaveBeenCalledWith(1);
});
