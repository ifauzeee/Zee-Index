import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/kv", () => ({
  kv: {
    acquireLock: vi.fn(),
    renewLock: vi.fn(),
    releaseLock: vi.fn(),
  },
}));

vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { kv } from "@/lib/kv";
import { CRON_LOCK_TTL_S } from "@/lib/constants";
import { withCronLock } from "@/lib/cron-lock";

const lockKv = vi.mocked(kv);
const lockKey = "zee-index:cron-lock:test";

describe("lib/cron-lock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lockKv.acquireLock.mockResolvedValue(true);
    lockKv.renewLock.mockResolvedValue(true);
    lockKv.releaseLock.mockResolvedValue(true);
  });

  afterEach(() => vi.useRealTimers());

  it("acquires an owner-token lock with the configured TTL and releases it", async () => {
    const result = await withCronLock(lockKey, async () => "ran");

    expect(result).toEqual({ ran: true, value: "ran" });
    const [key, owner, ttl] = lockKv.acquireLock.mock.calls[0];
    expect(key).toBe(lockKey);
    expect(owner).toEqual(expect.any(String));
    expect(ttl).toBe(CRON_LOCK_TTL_S);
    expect(lockKv.releaseLock).toHaveBeenCalledWith(key, owner);
  });

  it("skips when another owner holds the lock", async () => {
    lockKv.acquireLock.mockResolvedValue(false);
    const handler = vi.fn();

    const result = await withCronLock(lockKey, handler);

    expect(result).toEqual({ ran: false });
    expect(handler).not.toHaveBeenCalled();
    expect(lockKv.releaseLock).not.toHaveBeenCalled();
  });

  it("renews a lock while a long-running handler is active", async () => {
    vi.useFakeTimers();
    let finishHandler!: () => void;
    const handler = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finishHandler = () => resolve("done");
        }),
    );

    const run = withCronLock(lockKey, handler);
    await vi.waitFor(() => expect(handler).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(30_000);

    const [key, owner, ttl] = lockKv.acquireLock.mock.calls[0];
    expect(lockKv.renewLock).toHaveBeenCalledWith(key, owner, ttl);
    finishHandler();
    await expect(run).resolves.toEqual({ ran: true, value: "done" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("releases only the acquired owner token when the handler throws", async () => {
    await expect(
      withCronLock(lockKey, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    const [key, owner] = lockKv.acquireLock.mock.calls[0];
    expect(lockKv.releaseLock).toHaveBeenCalledWith(key, owner);
  });

  it("ignores a stale heartbeat after the lock expires", async () => {
    vi.useFakeTimers();
    let finishHandler!: () => void;
    lockKv.renewLock.mockResolvedValue(false);
    const run = withCronLock(
      lockKey,
      () =>
        new Promise<string>((resolve) => {
          finishHandler = () => resolve("done");
        }),
    );
    await vi.waitFor(() => expect(lockKv.acquireLock).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lockKv.renewLock).toHaveBeenCalledOnce();
    finishHandler();
    await expect(run).resolves.toEqual({ ran: true, value: "done" });
    expect(lockKv.releaseLock).toHaveBeenCalledOnce();
  });

  it("fails open when the lock store is unreachable", async () => {
    lockKv.acquireLock.mockRejectedValue(new Error("redis down"));

    await expect(withCronLock(lockKey, async () => "ran")).resolves.toEqual({
      ran: true,
      value: "ran",
    });
  });
});
