import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";

const { nav } = vi.hoisted(() => {
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
  return {
    nav: { push: vi.fn(), pathname: "/", params: new URLSearchParams() },
  };
});
const router = { push: nav.push };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.params,
}));
const t = (key: string) => key;
vi.mock("next-intl", () => ({ useTranslations: () => t }));

import Search from "@/components/features/Search";
import { useAppStore } from "@/lib/store";

const box = () => screen.getByRole<HTMLInputElement>("textbox");

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  useAppStore.setState({ currentFolderId: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("fills the box from the URL without navigating again", () => {
  nav.pathname = "/en/search";
  nav.params = new URLSearchParams(
    "q=report&searchType=fullText&mimeType=pdf&modifiedTime=any&folderId=f1",
  );
  render(<Search />);
  act(() => void vi.advanceTimersByTime(2_000));

  expect(box().value).toBe("report");
  // Pushing again would drop folderId or reset the search type.
  expect(nav.push).not.toHaveBeenCalled();
});

it("keeps text typed while the previous search is still loading", () => {
  nav.pathname = "/en";
  nav.params = new URLSearchParams();
  const { rerender } = render(<Search />);
  fireEvent.change(box(), { target: { value: "rep" } });
  act(() => void vi.advanceTimersByTime(600));
  expect(nav.push).toHaveBeenCalledTimes(1);

  fireEvent.change(box(), { target: { value: "report" } });
  nav.pathname = "/en/search";
  nav.params = new URLSearchParams(nav.push.mock.calls[0][0].split("?")[1]);
  rerender(<Search />);

  expect(box().value).toBe("report");
});

it("follows the URL on back and forward", () => {
  nav.pathname = "/en/search";
  const first = "q=one&searchType=name&mimeType=any&modifiedTime=any";
  nav.params = new URLSearchParams(first);
  const { rerender } = render(<Search />);
  fireEvent.change(box(), { target: { value: "two" } });
  act(() => void vi.advanceTimersByTime(600));
  expect(nav.push).toHaveBeenCalledTimes(1);
  const second = nav.push.mock.calls[0][0].split("?")[1];

  for (const [query, text] of [
    [second, "two"],
    [first, "one"],
    [second, "two"],
  ]) {
    nav.params = new URLSearchParams(query);
    rerender(<Search />);
    act(() => void vi.advanceTimersByTime(600));
    expect(box().value).toBe(text);
  }
  expect(nav.push).toHaveBeenCalledTimes(1);
});
