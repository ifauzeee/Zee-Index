import { expect, type Page } from "@playwright/test";

export const adminEmail = (
  process.env.E2E_ADMIN_EMAIL ||
  process.env.ADMIN_EMAILS ||
  ""
)
  .split(",")[0]
  .trim();
export const adminPassword =
  process.env.E2E_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD || "";

export async function login(page: Page, password = adminPassword) {
  await page.goto("/en/login");
  await page.locator("#email").fill(adminEmail);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Login with Email" }).click();
}

export async function loginAsAdmin(page: Page) {
  await login(page);
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
}
