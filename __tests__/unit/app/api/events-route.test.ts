import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockEventBus } = vi.hoisted(() => ({
  mockEventBus: {
    subscribe: vi.fn().mockReturnValue(vi.fn()),
  },
}));

vi.mock("@/lib/api-middleware", () => ({
  createUserRoute: (
    handler: (ctx: {
      request: NextRequest;
      session: { user: { email: string; role: string } };
    }) => Promise<Response>,
  ) => {
    return async (request: NextRequest) =>
      handler({
        request,
        session: { user: { email: "user@example.com", role: "USER" } },
      });
  },
}));

vi.mock("@/lib/events/eventBus", () => ({
  eventBus: mockEventBus,
}));

import { GET } from "@/app/api/events/route";

describe("app/api/events route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEventBus.subscribe.mockReturnValue(vi.fn());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("returns an SSE stream response", async () => {
    const request = new NextRequest("http://localhost:3000/api/events");

    const response = await GET(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/event-stream");
    expect(response.headers.get("Cache-Control")).toBe(
      "no-cache, no-transform",
    );
    expect(response.headers.get("Connection")).toBe("keep-alive");
    expect(response.headers.get("X-Accel-Buffering")).toBe("no");
  });

  it("unsubscribes and stops the heartbeat when the stream is cancelled", async () => {
    vi.useFakeTimers();
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");
    const request = new NextRequest("http://localhost:3000/api/events");

    const response = await GET(request);
    const unsubscribe = mockEventBus.subscribe.mock.results[0].value;

    await response.body!.cancel();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(clearIntervalSpy).toHaveBeenCalled();
  });

  it("unsubscribes when the request is aborted", async () => {
    const abortController = new AbortController();
    const request = new NextRequest("http://localhost:3000/api/events", {
      signal: abortController.signal,
    });

    await GET(request);
    const unsubscribe = mockEventBus.subscribe.mock.results[0].value;

    abortController.abort();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("cleans up only once when cancelled and then aborted", async () => {
    const abortController = new AbortController();
    const request = new NextRequest("http://localhost:3000/api/events", {
      signal: abortController.signal,
    });

    const response = await GET(request);
    const unsubscribe = mockEventBus.subscribe.mock.results[0].value;

    await response.body!.cancel();
    abortController.abort();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("ignores events delivered after the stream is cancelled", async () => {
    const request = new NextRequest("http://localhost:3000/api/events");

    const response = await GET(request);
    const listener = mockEventBus.subscribe.mock.calls[0][1];

    await response.body!.cancel();

    expect(() =>
      listener({
        type: "file:uploaded",
        userId: "user@example.com",
      }),
    ).not.toThrow();
  });
});
