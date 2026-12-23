import { test, expect } from "@playwright/test";

test("health reports the database and cache as healthy", async ({
  request,
}) => {
  const response = await request.get("/api/health");

  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    status: "ok",
    services: { database: "healthy", cache: "healthy" },
  });
});

test("public config is readable and holds no secret settings", async ({
  request,
}) => {
  const response = await request.get("/api/config/public");

  expect(response.status()).toBe(200);
  const config = await response.json();
  expect(config).toMatchObject({ appName: "Zee Index" });
  expect(JSON.stringify(config)).not.toMatch(/password|secret|token/i);
});

for (const path of [
  "/api/admin/stats",
  "/api/admin/users",
  "/api/share/list",
]) {
  test(`${path} refuses visitors who are not signed in`, async ({
    request,
  }) => {
    const response = await request.get(path);

    expect(response.status()).toBe(401);
    expect(await response.json()).toHaveProperty("error");
  });
}
