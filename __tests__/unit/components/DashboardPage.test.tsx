import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { push, mockUser } = vi.hoisted(() => ({
  push: vi.fn(),
  mockUser: { email: "a@example.com", role: "USER" },
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/hooks/useUser", () => ({ useUser: () => mockUser }));
vi.mock("@/hooks/useDataUsage", () => ({ useDataUsageQuery: () => ({}) }));
vi.mock("@/app/actions/dashboard", () => ({
  getDashboardData: async () => ({
    recentActivity: [1, 2, 3, 4].map((n) => ({
      id: String(n),
      type: "UPLOAD",
      itemName: `activity-${n}`,
      timestamp: 1_700_000_000_000,
    })),
    downloadCount: 0,
    storageUsage: "",
  }),
}));
vi.mock("@/app/actions/favorites", () => ({
  getFavorites: async () =>
    [1, 2, 3, 4].map((n) => ({
      id: String(n),
      name: `favorite-${n}`,
      mimeType: "text/plain",
      isFolder: false,
    })),
}));

import DashboardPage from "@/app/[locale]/(main)/dashboard/page";

async function renderDashboard(role: string) {
  mockUser.role = role;
  // As in app/providers.tsx.
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000 } },
  });
  render(
    <QueryClientProvider client={client}>
      <DashboardPage />
    </QueryClientProvider>,
  );
  await screen.findByText("activity-1");
  await screen.findByText("favorite-1");
}

beforeEach(() => push.mockClear());
afterEach(cleanup);

it("loads the favorites when it is the first page opened", async () => {
  await renderDashboard("USER");

  expect(screen.getByText("favorite-3")).toBeInTheDocument();
});

it("shows three items per card, with the quick links first", async () => {
  await renderDashboard("ADMIN");

  expect(screen.getByText("activity-3")).toBeInTheDocument();
  expect(screen.queryByText("activity-4")).toBeNull();
  expect(screen.getByText("favorite-3")).toBeInTheDocument();
  expect(screen.queryByText("favorite-4")).toBeNull();
  expect(
    screen
      .getByText("quickLinks")
      .compareDocumentPosition(screen.getByText("downloads")),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

it("sends admins to the full lists", async () => {
  await renderDashboard("ADMIN");

  for (const button of screen.getAllByText("viewAll")) fireEvent.click(button);
  expect(push.mock.calls).toEqual([["/admin/audit"], ["/favorites"]]);
});

it("expands the activity card for users without an activity page", async () => {
  await renderDashboard("USER");

  fireEvent.click(screen.getAllByText("viewAll")[0]);
  expect(screen.getByText("activity-4")).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText("showLess"));
  expect(screen.queryByText("activity-4")).toBeNull();
});
