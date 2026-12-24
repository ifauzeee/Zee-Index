import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const t = (key: string) => key;
const format = { dateTime: () => "date" };
vi.mock("next-intl", () => ({
  useTranslations: () => t,
  useFormatter: () => format,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ back: vi.fn() }) }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    status: "authenticated",
    data: { user: { role: "ADMIN" } },
  }),
}));
vi.mock("@/components/common/Loading", () => ({ default: () => null }));

import ActivityLogPage from "@/app/[locale]/admin/logs/page";

const log = (itemName: string) => ({
  type: "UPLOAD",
  timestamp: 1_700_000_000_000,
  itemName,
});

afterEach(cleanup);

it("renders the logs from the API envelope and loads the next page", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ logs: [log("first.txt")], hasMore: true }),
    )
    .mockResolvedValueOnce(
      Response.json({ logs: [log("second.txt")], hasMore: false }),
    );
  global.fetch = fetchMock;

  render(<ActivityLogPage />);
  await screen.findByText("first.txt");
  fireEvent.click(screen.getByText("loadMore"));
  await screen.findByText("second.txt");

  expect(screen.getByText("first.txt")).toBeTruthy();
  expect(screen.queryByText("loadMore")).toBeNull();
  expect(fetchMock).toHaveBeenLastCalledWith("/api/admin/logs?offset=1");
});

it("shows an error instead of an empty log when the request fails", async () => {
  global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 500 }));

  render(<ActivityLogPage />);

  await screen.findByText("loadError");
  expect(screen.queryByText("empty")).toBeNull();
});
