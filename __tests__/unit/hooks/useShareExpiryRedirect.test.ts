import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { useShareExpiryRedirect } from "@/hooks/useShareExpiryRedirect";

const DAY_MS = 86_400_000;
const tokenExpiringIn = (ms: number) =>
  `h.${btoa(JSON.stringify({ exp: Math.floor((Date.now() + ms) / 1000) }))}.s`;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("does not schedule a delay that overflows setTimeout", () => {
  const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
  renderHook(() => useShareExpiryRedirect(tokenExpiringIn(30 * DAY_MS)));

  const delays = setTimeoutSpy.mock.calls.map(([, delay]) => delay ?? 0);
  expect(delays.every((delay) => delay <= 2_147_483_647)).toBe(true);
  expect(router.push).not.toHaveBeenCalled();
});

it("redirects when a shorter link expires", () => {
  renderHook(() => useShareExpiryRedirect(tokenExpiringIn(DAY_MS)));
  vi.advanceTimersByTime(DAY_MS - 5_000);
  expect(router.push).not.toHaveBeenCalled();

  vi.advanceTimersByTime(10_000);
  expect(router.push).toHaveBeenCalledWith(
    expect.stringContaining("/login?error=ShareLinkExpired"),
  );
});

it("redirects at once when the link has already expired", () => {
  renderHook(() => useShareExpiryRedirect(tokenExpiringIn(-DAY_MS)));
  expect(router.push).toHaveBeenCalledTimes(1);
});
