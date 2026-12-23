import { NextResponse } from "next/server";
import { ERROR_MESSAGES } from "@/lib/constants";
import { createUserRoute } from "@/lib/api-middleware";
import { eventBus, AppEvent } from "@/lib/events/eventBus";

export const dynamic = "force-dynamic";

const MAX_STREAMS_PER_USER = 5;
// shortcut: counted per process; move to Redis when running several instances.
const openStreams = new Map<string, number>();

export const GET = createUserRoute(
  async ({ request, session }) => {
    const userId = session.user.email || "guest";
    const userRole = (session.user.role as string) || "USER";

    const open = openStreams.get(userId) ?? 0;
    if (open >= MAX_STREAMS_PER_USER) {
      return NextResponse.json(
        { error: ERROR_MESSAGES.RATE_LIMIT_EXCEEDED, code: "RATE_LIMITED" },
        { status: 429 },
      );
    }
    openStreams.set(userId, open + 1);

    const encoder = new TextEncoder();
    const id = crypto.randomUUID();
    let cleanupStream = () => {};

    const stream = new ReadableStream({
      start(controller) {
        let closed = false;
        let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
        let unsubscribe = () => {};

        const cleanup = () => {
          if (closed) return;
          closed = true;
          const left = (openStreams.get(userId) ?? 1) - 1;
          if (left > 0) openStreams.set(userId, left);
          else openStreams.delete(userId);
          unsubscribe();
          if (heartbeatInterval !== null) {
            clearInterval(heartbeatInterval);
          }
          try {
            controller.close();
          } catch {
            // The stream may already be closed or cancelled by the client.
          }
        };

        const enqueue = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            cleanup();
          }
        };

        cleanupStream = cleanup;

        const connectEvent = `event: connected\ndata: ${JSON.stringify({
          type: "connected",
          timestamp: Date.now(),
          user: session.user?.email,
        })}\n\n`;
        enqueue(connectEvent);

        unsubscribe = eventBus.subscribe(id, (event: AppEvent) => {
          const isRelevant =
            userRole === "ADMIN" ||
            event.userId === userId ||
            event.userEmail === session.user?.email;

          if (isRelevant || userRole === "ADMIN") {
            const sseEvent = `event: activity\ndata: ${JSON.stringify([event])}\n\n`;
            enqueue(sseEvent);
          }
        });

        heartbeatInterval = setInterval(() => {
          const heartbeat = `event: heartbeat\ndata: ${JSON.stringify({ timestamp: Date.now() })}\n\n`;
          enqueue(heartbeat);
        }, 30000);

        request.signal.addEventListener("abort", cleanup, { once: true });
      },
      cancel() {
        cleanupStream();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  },
  { rateLimit: false },
);
