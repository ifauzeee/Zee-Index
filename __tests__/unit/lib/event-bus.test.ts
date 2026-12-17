// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppEvent } from "@/lib/telemetry";

const redis = vi.hoisted(() => ({
  instances: [] as Array<{
    status: string;
    handlers: Map<string, (...args: unknown[]) => void>;
  }>,
  publish: vi.fn(),
  subscribe: vi.fn(),
  failNext: false,
}));

vi.mock("ioredis", () => {
  class FakeRedis {
    status = "ready";
    handlers = new Map<string, (...args: unknown[]) => void>();

    constructor() {
      if (redis.failNext) {
        redis.failNext = false;
        throw new Error("redis unavailable");
      }
      redis.instances.push(this);
    }

    on(event: string, handler: (...args: unknown[]) => void) {
      this.handlers.set(event, handler);
      return this;
    }

    subscribe(channel: string, callback: (err: Error | null) => void) {
      return redis.subscribe(channel, callback);
    }

    publish(channel: string, message: string) {
      return redis.publish(channel, message);
    }
  }

  return { default: FakeRedis };
});

const kv = vi.hoisted(() => ({
  lpush: vi.fn(),
  ltrim: vi.fn(),
}));

vi.mock("@/lib/kv", () => ({ kv }));

import { EventBus } from "@/lib/events/eventBus";

function emitAlert(bus: EventBus) {
  return bus.emit({
    type: "system:alert",
    message: "test alert",
    severity: "info",
  });
}

describe("EventBus publishing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redis.instances.length = 0;
    redis.failNext = false;
    process.env.REDIS_URL = "redis://localhost:6379";
    redis.publish.mockResolvedValue(1);
    kv.lpush.mockResolvedValue(1);
    kv.ltrim.mockResolvedValue("OK");
  });

  it("publishes to Redis before this process subscribes", async () => {
    const bus = new EventBus();

    await emitAlert(bus);

    expect(redis.publish).toHaveBeenCalledWith(
      "zee-index:events",
      expect.stringContaining("test alert"),
    );
  });

  it("keeps the publisher working after a subscriber creation failure", async () => {
    redis.failNext = true;
    const bus = new EventBus();

    bus.subscribe("listener", () => {});
    await emitAlert(bus);

    expect(redis.publish).toHaveBeenCalledTimes(1);
  });

  it("delivers locally while the subscription is still pending, once", async () => {
    const bus = new EventBus();
    const received: AppEvent[] = [];
    bus.subscribe("listener", (event) => received.push(event));

    await emitAlert(bus);

    // The subscription has not been acknowledged yet, so the publisher's
    // Redis echo cannot reach local listeners. Deliver it directly.
    expect(received).toHaveLength(1);

    const subscriber = redis.instances[0];
    const messageHandler = subscriber.handlers.get("message");
    const published = redis.publish.mock.calls[0][1] as string;
    messageHandler?.("zee-index:events", published);

    // The late Redis echo must not deliver the same event twice.
    expect(received).toHaveLength(1);
  });

  it("delivers once when the echo arrives while publish is still pending", async () => {
    const bus = new EventBus();
    const received: AppEvent[] = [];
    bus.subscribe("listener", (event) => received.push(event));

    let resolvePublish!: (value: unknown) => void;
    redis.publish.mockReturnValue(
      new Promise((resolve) => {
        resolvePublish = resolve;
      }),
    );

    const emitting = emitAlert(bus);
    await vi.waitFor(() => expect(redis.publish).toHaveBeenCalledTimes(1));

    const subscriber = redis.instances[0];
    const messageHandler = subscriber.handlers.get("message");
    const published = redis.publish.mock.calls[0][1] as string;
    messageHandler?.("zee-index:events", published);

    resolvePublish(1);
    await emitting;

    expect(received).toHaveLength(1);
  });

  it("notifies local listeners when Redis is not configured", async () => {
    delete process.env.REDIS_URL;
    const bus = new EventBus();
    const received: AppEvent[] = [];
    bus.subscribe("listener", (event) => received.push(event));

    await emitAlert(bus);

    expect(received).toHaveLength(1);
    expect(received[0].message).toBe("test alert");
  });
});
