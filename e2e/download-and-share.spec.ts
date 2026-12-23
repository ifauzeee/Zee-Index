import { test, expect, type APIRequestContext } from "@playwright/test";
import { adminEmail, adminPassword, loginAsAdmin } from "./admin-login";

// Served from e2e/fixtures/storage, see playwright.config.ts.
const FILE_ID = "local-storage:hello.txt";
const CONTENT = "Hello from the Zee-Index E2E fixture.";
const downloadUrl = (fileId = FILE_ID, extra = "") =>
  `/api/download?fileId=${encodeURIComponent(fileId)}${extra}`;

test.describe("Local storage", () => {
  test("lists a folder and opens a file from it", async ({ page }) => {
    await page.goto("/en/folder/local-storage%3A");

    await expect(page.getByText("docs", { exact: true })).toBeVisible();
    await page.getByText("hello.txt", { exact: true }).click();

    await expect(page).toHaveURL(/\/file\/local-storage%3Ahello\.txt\//);
    await page.getByRole("button", { name: "Open Preview" }).click();
    await expect(page.getByText(CONTENT)).toBeVisible();
  });

  test("the API lists exactly the files on disk", async ({ request }) => {
    const response = await request.get("/api/files?folderId=local-storage:");

    expect(response.status()).toBe(200);
    const { files } = await response.json();
    expect(files.map((file: { name: string }) => file.name).sort()).toEqual([
      "docs",
      "hello.txt",
    ]);
  });
});

test.describe("Download", () => {
  test("sends the whole file as an attachment", async ({ request }) => {
    const response = await request.get(downloadUrl());

    expect(response.status()).toBe(200);
    expect(response.headers()["content-disposition"]).toContain(
      'attachment; filename="hello.txt"',
    );
    expect((await response.text()).trim()).toBe(CONTENT);
  });

  test("answers HEAD without a body", async ({ request }) => {
    const response = await request.head(downloadUrl());

    expect(response.status()).toBe(200);
    expect(response.headers()["accept-ranges"]).toBe("bytes");
  });

  test("sends only the requested range", async ({ request }) => {
    const response = await request.get(downloadUrl(), {
      headers: { Range: "bytes=0-4" },
    });

    expect(response.status()).toBe(206);
    expect(response.headers()["content-range"]).toMatch(/^bytes 0-4\/\d+$/);
    expect(await response.text()).toBe("Hello");
  });

  for (const [name, url, status] of [
    ["a missing fileId", "/api/download", 400],
    ["a path outside the storage", downloadUrl("local-storage:../x"), 400],
    ["a file that does not exist", downloadUrl("local-storage:none.txt"), 404],
    ["a forged share token", downloadUrl(FILE_ID, "&share_token=a.b.c"), 401],
  ] as const) {
    test(`refuses ${name}`, async ({ request }) => {
      const response = await request.get(url);

      expect(response.status()).toBe(status);
      expect(await response.json()).toHaveProperty("error");
    });
  }
});

test.describe("Share links", () => {
  test.skip(
    !adminEmail || !adminPassword,
    "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD",
  );

  test("work until they expire or are revoked", async ({ page, request }) => {
    await loginAsAdmin(page);
    const admin: APIRequestContext = page.request;
    const share = async (options: object) => {
      const response = await admin.post("/api/share", {
        data: {
          path: `/folder/${encodeURIComponent("local-storage:")}/file/${encodeURIComponent(FILE_ID)}/hello.txt`,
          itemName: "hello.txt",
          type: "timed",
          expiresIn: "1h",
          ...options,
        },
      });
      expect(response.status()).toBe(200);
      return (await response.json()) as { token: string; jti: string };
    };
    // `request` has no session: this is what the recipient gets.
    const open = async (token: string) =>
      (
        await request.get(downloadUrl(FILE_ID, `&share_token=${token}`))
      ).status();

    const active = await share({});
    const short = await share({ expiresIn: "1s" });
    const membersOnly = await share({ loginRequired: true });

    expect(await open(active.token)).toBe(200);
    expect(await open(membersOnly.token)).toBe(401);
    await expect.poll(() => open(short.token)).toBe(401);

    const revoked = await admin.post("/api/share/revoke", {
      data: { jti: active.jti },
    });
    expect(revoked.status()).toBe(200);
    expect(await open(active.token)).toBe(401);
  });
});
