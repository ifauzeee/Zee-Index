import { expect, it, vi } from "vitest";

const getPublicAppConfig = vi.hoisted(() => vi.fn());
vi.mock("@/lib/app-config", () => ({ getPublicAppConfig }));

import { applyAuthorVisibility } from "@/lib/author-visibility";

const item = {
  name: "a.txt",
  owners: [{ displayName: "Owner" }],
  lastModifyingUser: { displayName: "Editor" },
};

it.each([
  { hideAuthor: true, isAdmin: false, visible: false },
  { hideAuthor: true, isAdmin: true, visible: true },
  { hideAuthor: false, isAdmin: false, visible: true },
])(
  "hideAuthor=$hideAuthor, isAdmin=$isAdmin: author visible=$visible",
  async ({ hideAuthor, isAdmin, visible }) => {
    getPublicAppConfig.mockResolvedValue({ hideAuthor });

    const sent = JSON.stringify(await applyAuthorVisibility(item, isAdmin));

    expect(sent).toContain("a.txt");
    expect(sent.includes("Owner")).toBe(visible);
    expect(sent.includes("Editor")).toBe(visible);
  },
);
