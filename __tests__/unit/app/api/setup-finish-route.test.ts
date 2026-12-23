import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockInvalidateAccessToken,
  mockIsAppConfigured,
  mockExistsSync,
  mockReadFileSync,
  mockWriteFileSync,
} = vi.hoisted(() => ({
  mockInvalidateAccessToken: vi.fn(),
  mockIsAppConfigured: vi.fn(),
  mockExistsSync: vi.fn(),
  mockReadFileSync: vi.fn(),
  mockWriteFileSync: vi.fn(),
}));

vi.mock("@/lib/api-middleware", () => ({
  createPublicRoute: (
    handler: (context: {
      request: NextRequest;
      body: Record<string, string>;
    }) => Promise<Response>,
  ) => {
    return async (request: NextRequest) => {
      const body = (await request.json()) as Record<string, string>;
      return handler({ request, body });
    };
  },
}));

vi.mock("fs", () => ({
  default: {
    existsSync: mockExistsSync,
    readFileSync: mockReadFileSync,
    writeFileSync: mockWriteFileSync,
  },
  existsSync: mockExistsSync,
  readFileSync: mockReadFileSync,
  writeFileSync: mockWriteFileSync,
}));

vi.mock("@/lib/drive", () => ({
  invalidateAccessToken: mockInvalidateAccessToken,
}));

vi.mock("@/lib/config", () => ({
  isAppConfigured: mockIsAppConfigured,
}));

import { POST } from "@/app/api/setup/finish/route";
import {
  escapeEnvValue,
  writeEnvValue,
  hasPersistedSetupConfig,
  isAllowedSetupRequestOrigin,
} from "@/lib/setup-session";

describe("app/api/setup/finish route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAppConfigured.mockResolvedValue(false);
    process.env.SETUP_TOKEN = "operator-setup-token-123";
    mockExistsSync.mockReturnValue(false);
    mockReadFileSync.mockReturnValue("");
    mockWriteFileSync.mockImplementation(() => {});
    mockInvalidateAccessToken.mockResolvedValue(undefined);
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ refresh_token: "refresh-token-value" }),
    }) as unknown as typeof fetch;
  });

  it("accepts only same-origin setup requests", () => {
    const request = new NextRequest("http://localhost:3000/api/setup/finish", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });

    expect(isAllowedSetupRequestOrigin(request)).toBe(true);
    expect(
      isAllowedSetupRequestOrigin(
        new NextRequest("http://localhost:3000/api/setup/finish", {
          method: "POST",
          headers: { origin: "https://evil.example.com" },
        }),
      ),
    ).toBe(false);
  });

  it("trusts X-Forwarded-Proto from a TLS-terminating proxy", () => {
    // Cloudflare terminates TLS and forwards plain http to the app, so the
    // browser origin is https while the request URL is http.
    const request = new NextRequest(
      "http://127.0.0.1:26221/api/setup/prepare",
      {
        method: "POST",
        headers: {
          origin: "https://www.zee-index.xyz",
          host: "127.0.0.1:26221",
          "x-forwarded-host": "www.zee-index.xyz",
          "x-forwarded-proto": "https",
        },
      },
    );

    expect(isAllowedSetupRequestOrigin(request)).toBe(true);
  });

  it("accepts an https origin when a TLS proxy strips the forwarded headers", () => {
    // Real deployment: Cloudflare forwards to the app over plain http and the
    // X-Forwarded-* headers do not reach it. The Origin is https because that
    // is what the browser sees, so the scheme must not decide the match.
    const request = new NextRequest(
      "http://127.0.0.1:26221/api/setup/prepare",
      {
        method: "POST",
        headers: {
          origin: "https://www.zee-index.xyz",
          host: "www.zee-index.xyz",
        },
      },
    );

    expect(isAllowedSetupRequestOrigin(request)).toBe(true);
    expect(
      isAllowedSetupRequestOrigin(
        new NextRequest("http://127.0.0.1:26221/api/setup/prepare", {
          method: "POST",
          headers: {
            origin: "https://evil.example.com",
            host: "www.zee-index.xyz",
          },
        }),
      ),
    ).toBe(false);
  });

  it("detects when setup credentials already exist in .env", () => {
    expect(
      hasPersistedSetupConfig(
        [
          'GOOGLE_CLIENT_ID="id"',
          'GOOGLE_CLIENT_SECRET="secret"',
          'GOOGLE_REFRESH_TOKEN="refresh"',
          'NEXT_PUBLIC_ROOT_FOLDER_ID="root"',
        ].join("\n"),
      ),
    ).toBe(true);
  });

  it("strips dangerous line breaks from env values", () => {
    expect(escapeEnvValue('abc"\nNEXTAUTH_SECRET=hijack')).toBe(
      'abc\\"NEXTAUTH_SECRET=hijack',
    );
  });

  it("escapes double quotes so they cannot close the .env value", () => {
    expect(escapeEnvValue('a"b')).toBe('a\\"b');
  });

  it("writes a value containing $& to .env verbatim", () => {
    // $& is the "whole match" token in String.replace; a replacer function
    // must be used so it is not substituted.
    const written = writeEnvValue("KEY=first", "KEY", "a$&b");
    expect(written).toBe('KEY="a$&b"');
  });

  it("appends the key when it is not already present", () => {
    const written = writeEnvValue("OTHER=1", "KEY", "a$&b");
    expect(written).toContain('KEY="a$&b"');
  });

  it("rejects cross-origin setup submissions", async () => {
    const response = await POST(
      new NextRequest("http://localhost:3000/api/setup/finish", {
        method: "POST",
        headers: {
          origin: "https://evil.example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          clientId: "client-id",
          clientSecret: "client-secret",
          authCode: "auth-code",
          redirectUri: "http://localhost:3000/setup",
          rootFolderId: "root-folder",
        }),
      }),
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "Forbidden" });
  });

  it("rejects repeated setup when credentials are already persisted", async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(
      [
        'GOOGLE_CLIENT_ID="id"',
        'GOOGLE_CLIENT_SECRET="secret"',
        'GOOGLE_REFRESH_TOKEN="refresh"',
        'NEXT_PUBLIC_ROOT_FOLDER_ID="root"',
      ].join("\n"),
    );

    const response = await POST(
      new NextRequest("http://localhost:3000/api/setup/finish", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          clientId: "client-id",
          clientSecret: "client-secret",
          authCode: "auth-code",
          redirectUri: "http://localhost:3000/setup",
          rootFolderId: "root-folder",
        }),
      }),
    );

    expect(response.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("does not return secrets when writing .env succeeds", async () => {
    const response = await POST(
      new NextRequest("http://localhost:3000/api/setup/finish", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          clientId: "client-id",
          clientSecret: "client-secret",
          authCode: "auth-code",
          redirectUri: "http://localhost:3000/setup",
          rootFolderId: "root-folder",
          setupToken: "operator-setup-token-123",
        }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        restartNeeded: true,
        manualConfigNeeded: false,
        manualConfigData: null,
      }),
    );
  });

  it.each([
    ["operator-setup-token-123", 200],
    ["wrong-token", 403],
  ])(
    "only returns the values to copy with a valid setup token (%s)",
    async (setupToken, status) => {
      mockWriteFileSync.mockImplementation(() => {
        throw new Error("EACCES");
      });

      const response = await POST(
        new NextRequest("http://localhost:3000/api/setup/finish", {
          method: "POST",
          headers: {
            origin: "http://localhost:3000",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            clientId: "client-id",
            clientSecret: "client-secret",
            authCode: "auth-code",
            redirectUri: "http://localhost:3000/setup",
            rootFolderId: "root-folder",
            setupToken,
          }),
        }),
      );

      expect(response.status).toBe(status);
      const { manualConfigData } = await response.json();
      expect(manualConfigData?.GOOGLE_REFRESH_TOKEN).toBe(
        status === 200 ? "refresh-token-value" : undefined,
      );
    },
  );

  describe("values already in the environment", () => {
    const ENV_KEYS = [
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "NEXT_PUBLIC_ROOT_FOLDER_ID",
    ] as const;
    const saved: Record<string, string | undefined> = {};

    beforeEach(() => {
      for (const key of ENV_KEYS) saved[key] = process.env[key];
      process.env.GOOGLE_CLIENT_ID = "env-client-id";
      process.env.GOOGLE_CLIENT_SECRET = "env-client-secret";
      process.env.NEXT_PUBLIC_ROOT_FOLDER_ID = "env-root-folder";
    });

    afterEach(() => {
      for (const key of ENV_KEYS) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    });

    function finishWith(body: Record<string, string>) {
      return POST(
        new NextRequest("http://localhost:3000/api/setup/finish", {
          method: "POST",
          headers: {
            origin: "http://localhost:3000",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            authCode: "auth-code",
            redirectUri: "http://localhost:3000/setup",
            setupToken: "operator-setup-token-123",
            ...body,
          }),
        }),
      );
    }

    it("uses the client ID, secret and root folder from .env when the form leaves them out", async () => {
      const response = await finishWith({});

      expect(response.status).toBe(200);
      const tokenRequest = (global.fetch as ReturnType<typeof vi.fn>).mock
        .calls[0][1] as { body: URLSearchParams };
      expect(tokenRequest.body.get("client_id")).toBe("env-client-id");
      expect(tokenRequest.body.get("client_secret")).toBe("env-client-secret");
      const written = mockWriteFileSync.mock.calls[0][1] as string;
      expect(written).toContain('GOOGLE_REFRESH_TOKEN="refresh-token-value"');
      expect(written).toContain('NEXT_PUBLIC_ROOT_FOLDER_ID="env-root-folder"');
    });

    it("prefers values entered in the form", async () => {
      await finishWith({ clientId: "form-id", clientSecret: "form-secret" });

      const tokenRequest = (global.fetch as ReturnType<typeof vi.fn>).mock
        .calls[0][1] as { body: URLSearchParams };
      expect(tokenRequest.body.get("client_id")).toBe("form-id");
      expect(tokenRequest.body.get("client_secret")).toBe("form-secret");
    });

    it("answers 400 when a value is in neither the form nor .env", async () => {
      delete process.env.GOOGLE_CLIENT_SECRET;

      const response = await finishWith({});

      expect(response.status).toBe(400);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe("first-run setup token (Z2-26)", () => {
    function finish(setupToken?: string) {
      return POST(
        new NextRequest("http://localhost:3000/api/setup/finish", {
          method: "POST",
          headers: {
            origin: "http://localhost:3000",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            clientId: "client-id",
            clientSecret: "client-secret",
            authCode: "auth-code",
            redirectUri: "http://localhost:3000/setup",
            rootFolderId: "attacker-folder",
            ...(setupToken === undefined ? {} : { setupToken }),
          }),
        }),
      );
    }

    it.each([undefined, "", "wrong-token-value-0000"])(
      "refuses to configure an unconfigured instance with token %j",
      async (token) => {
        const response = await finish(token);

        expect(response.status).toBe(403);
        expect(global.fetch).not.toHaveBeenCalled();
        expect(mockWriteFileSync).not.toHaveBeenCalled();
      },
    );

    it("derives a stable token from NEXTAUTH_SECRET when SETUP_TOKEN is unset", async () => {
      delete process.env.SETUP_TOKEN;
      process.env.NEXTAUTH_SECRET = "n".repeat(32);
      const { getSetupToken } = await import("@/lib/setup-token");

      const token = getSetupToken();

      expect(token).toMatch(/^[0-9a-f]{24}$/);
      expect(getSetupToken()).toBe(token);
      expect((await finish(token)).status).toBe(200);
    });
  });
});
