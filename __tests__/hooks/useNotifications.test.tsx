import { expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useNotifications } from "@/hooks/useNotifications";

// The store persists to localStorage, which this environment lacks.
vi.hoisted(() => {
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
});

const session = { data: { user: { role: "ADMIN" } } };
vi.mock("next-auth/react", () => ({ useSession: () => session }));
const queryClient = {};
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => queryClient }));

it("keeps reconnecting, at most a minute apart", () => {
  vi.useFakeTimers();
  const sources: Array<{ onerror?: () => void }> = [];
  vi.stubGlobal(
    "EventSource",
    class {
      onerror?: () => void;
      constructor() {
        sources.push(this);
      }
      addEventListener() {}
      close() {}
    },
  );

  const { unmount } = renderHook(() => useNotifications());
  for (let attempt = 1; attempt <= 12; attempt++) {
    expect(sources).toHaveLength(attempt);
    act(() => {
      sources[attempt - 1].onerror?.();
      vi.advanceTimersByTime(60_000);
    });
  }

  sources.at(-1)?.onerror?.();
  unmount();
  vi.advanceTimersByTime(120_000);
  expect(sources).toHaveLength(13);
  vi.useRealTimers();
});
