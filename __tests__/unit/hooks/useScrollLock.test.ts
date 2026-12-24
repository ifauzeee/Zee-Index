import { expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { useScrollLock } from "@/hooks/useScrollLock";

it("stays locked until the last user is gone", () => {
  const locked = () => document.body.classList.contains("scroll-locked");
  const first = renderHook(() => useScrollLock());
  const second = renderHook(() => useScrollLock());

  first.unmount();
  expect(locked()).toBe(true);
  second.unmount();
  expect(locked()).toBe(false);
});
