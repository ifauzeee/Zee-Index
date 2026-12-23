import { test, expect } from "@playwright/test";

test.describe("Visitors who are not signed in", () => {
  for (const path of ["/", "/admin", "/setup"]) {
    test(`${path} asks for a login and remembers the page`, async ({
      page,
    }) => {
      await page.goto(path);

      await expect(page).toHaveURL(
        `/en/login?callbackUrl=${encodeURIComponent(path)}`,
      );
      await expect(page).toHaveTitle(/Zee Index/);
      await expect(page.locator("#email")).toBeVisible();
      await expect(page.locator("#password")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Login with Email" }),
      ).toBeVisible();
    });
  }

  test("a share page without a token says the link is invalid", async ({
    page,
  }) => {
    await page.goto("/en/share/invalid-share-id-for-e2e");

    await expect(page.getByText("Failed to Load")).toBeVisible();
  });

  test("a share page with a bad token leads to the login page", async ({
    page,
  }) => {
    await page.goto("/share/x?share_token=not-a-valid-jwt");

    await expect(page).toHaveURL(/\/en\/login\?error=ShareLinkExpired&/);
  });
});
