import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname }));

import { NextIntlClientProvider } from "next-intl";
import id from "@/messages/id.json";
import AdminSubNav from "@/components/admin/AdminSubNav";

it("shows the menu and marks the active page on localized admin URLs", () => {
  usePathname.mockReturnValue("/id/admin/logs");
  render(
    <NextIntlClientProvider locale="id" messages={id}>
      <AdminSubNav />
    </NextIntlClientProvider>,
  );

  expect(screen.getAllByRole("link")).toHaveLength(7);
  expect(screen.getByText("Log Aktivitas").className).toContain("text-primary");
  expect(screen.getByText("Dasbor").className).not.toContain("text-primary");
});

it("renders nothing outside the admin area", () => {
  usePathname.mockReturnValue("/id/folder/abc");
  const { container } = render(
    <NextIntlClientProvider locale="id" messages={id}>
      <AdminSubNav />
    </NextIntlClientProvider>,
  );
  expect(container.innerHTML).toBe("");
});
