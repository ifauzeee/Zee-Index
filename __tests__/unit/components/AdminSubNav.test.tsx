import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname }));

import AdminSubNav from "@/components/admin/AdminSubNav";

it("shows the menu and marks the active page on localized admin URLs", () => {
  usePathname.mockReturnValue("/id/admin/logs");
  render(<AdminSubNav />);

  expect(screen.getAllByRole("link")).toHaveLength(7);
  expect(screen.getByText("Activity Logs").className).toContain("text-primary");
  expect(screen.getByText("Dashboard").className).not.toContain("text-primary");
});

it("renders nothing outside the admin area", () => {
  usePathname.mockReturnValue("/id/folder/abc");
  const { container } = render(<AdminSubNav />);
  expect(container.innerHTML).toBe("");
});
