import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryCache } from "@/lib/memory-cache";
import { InMemoryKV } from "@/lib/kv/memory-kv";
import { RedisKV } from "@/lib/kv/redis-kv";

class FakeRedisClient {
  get = vi.fn();
  incr = vi.fn();
  sismember = vi.fn();
  sadd = vi.fn();
  srem = vi.fn();
}

function createRedisKV(client: FakeRedisClient): RedisKV {
  const kv = Object.create(RedisKV.prototype) as RedisKV;
  (kv as unknown as { client: FakeRedisClient }).client = client;
  return kv;
}

describe("KV set membership cache", () => {
  beforeEach(() => {
    memoryCache.clear();
  });

  it("reads a counter fresh after incr", async () => {
    const client = new FakeRedisClient();
    client.get.mockResolvedValueOnce("1").mockResolvedValueOnce("2");
    client.incr.mockResolvedValue(2);
    const kv = createRedisKV(client);

    await expect(kv.get("counter")).resolves.toBe(1);
    await kv.incr("counter");
    await expect(kv.get("counter")).resolves.toBe(2);
  });

  describe("InMemoryKV", () => {
    it("returns fresh membership after sadd", async () => {
      const kv = new InMemoryKV();
      const key = "folder:access:folder-1";

      await expect(kv.sismember(key, "user@example.com")).resolves.toBe(0);
      await kv.sadd(key, "user@example.com");

      await expect(kv.sismember(key, "user@example.com")).resolves.toBe(1);
    });

    it("returns fresh membership after srem", async () => {
      const kv = new InMemoryKV();
      const key = "folder:access:folder-1";
      await kv.sadd(key, "user@example.com");

      await expect(kv.sismember(key, "user@example.com")).resolves.toBe(1);
      await kv.srem(key, "user@example.com");

      await expect(kv.sismember(key, "user@example.com")).resolves.toBe(0);
    });
  });

  describe("RedisKV", () => {
    it("returns fresh membership after sadd", async () => {
      const client = new FakeRedisClient();
      const kv = createRedisKV(client);
      const key = "folder:access:folder-1";
      client.sismember.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
      client.sadd.mockResolvedValue(1);

      await expect(kv.sismember(key, "user@example.com")).resolves.toBe(0);
      await kv.sadd(key, "user@example.com");
      await expect(kv.sismember(key, "user@example.com")).resolves.toBe(1);

      expect(client.sismember).toHaveBeenCalledTimes(2);
    });

    it("returns fresh membership after srem", async () => {
      const client = new FakeRedisClient();
      const kv = createRedisKV(client);
      const key = "folder:access:folder-1";
      client.sismember.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
      client.srem.mockResolvedValue(1);

      await expect(kv.sismember(key, "user@example.com")).resolves.toBe(1);
      await kv.srem(key, "user@example.com");
      await expect(kv.sismember(key, "user@example.com")).resolves.toBe(0);

      expect(client.sismember).toHaveBeenCalledTimes(2);
    });
  });
});
