import { test, expect } from "@playwright/test";
import { adminEmail, adminPassword, login, loginAsAdmin } from "./admin-login";

test.skip(
  !adminEmail || !adminPassword,
  "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD",
);

test("the admin signs in and opens the dashboard", async ({ page }) => {
  await loginAsAdmin(page);

  await page.goto("/en/admin");

  await expect(
    page.getByRole("heading", { name: "Admin Dashboard" }),
  ).toBeVisible({ timeout: 30_000 });
});

test("a wrong password does not sign in", async ({ page }) => {
  await login(page, "definitely-wrong-password-xyz");

  await expect(
    page.getByText("Incorrect email or password. Please try again."),
  ).toBeVisible();
  await page.goto("/en/admin");
  await expect(page).toHaveURL(/\/en\/login\?/);
});
