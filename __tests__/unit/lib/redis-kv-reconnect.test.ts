// @vitest-environment node
import { createServer, type Server, type Socket } from "node:net";
import { afterEach, expect, it } from "vitest";
import { RedisKV } from "@/lib/kv/redis-kv";

const sockets = new Set<Socket>();
let server: Server | undefined;
let kv: RedisKV | undefined;

// Answers INFO (the ready check) and replies OK to everything else.
function startFakeRedis(port: number): Promise<number> {
  const next = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
    socket.on("data", (data) => {
      // One chunk can hold several pipelined commands; each needs a reply.
      for (const command of data.toString().split(/^(?=\*\d+\r\n)/m)) {
        const isInfo = /^\*\d+\r\n\$4\r\ninfo\r\n/i.test(command);
        socket.write(isInfo ? "$9\r\nloading:0\r\n" : "+OK\r\n");
      }
    });
  });
  server = next;
  return new Promise((resolve, reject) => {
    next.once("error", reject);
    next.listen(port, "127.0.0.1", () => {
      const address = next.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

function stopFakeRedis(): Promise<void> {
  const current = server;
  server = undefined;
  for (const socket of sockets) socket.destroy();
  return new Promise((resolve) => {
    if (current) current.close(() => resolve());
    else resolve();
  });
}

afterEach(async () => {
  const internals = kv as unknown as
    { client: { disconnect(): void } } | undefined;
  internals?.client.disconnect();
  await stopFakeRedis();
});

it("reconnects after an outage longer than five retries", async () => {
  const port = await startFakeRedis(0);
  kv = new RedisKV(`redis://127.0.0.1:${port}`);
  await expect(kv.set("a", 1)).resolves.toBe("OK");

  await stopFakeRedis();
  // Five retries used to take 3s, after which the client gave up for good.
  await new Promise((resolve) => setTimeout(resolve, 4500));
  await startFakeRedis(port);

  await expect(kv.set("b", 2)).resolves.toBe("OK");
}, 15_000);
