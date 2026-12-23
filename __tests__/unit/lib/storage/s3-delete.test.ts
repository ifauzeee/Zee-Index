import { beforeEach, describe, expect, it, vi } from "vitest";
import { S3Client } from "@aws-sdk/client-s3";
import { S3StorageProvider } from "@/lib/storage/providers/s3";

type Command = {
  constructor: { name: string };
  input: Record<string, unknown>;
};

describe("S3StorageProvider.deleteFile", () => {
  let commands: Command[];
  let contents: { Key: string }[];

  beforeEach(() => {
    commands = [];
    contents = [];
    process.env.STORAGE_S3_BUCKET = "bucket";
    vi.spyOn(S3Client.prototype, "send").mockImplementation((async (
      command: Command,
    ) => {
      commands.push(command);
      return { Contents: contents };
    }) as never);
  });

  const deletedKeys = () =>
    commands
      .filter((c) => c.constructor.name === "DeleteObjectCommand")
      .map((c) => c.input.Key);

  it("deletes the exact object key", async () => {
    const provider = new S3StorageProvider();
    await expect(provider.deleteFile("s3:docs/a.pdf")).resolves.toBe(true);
    expect(deletedKeys()).toEqual(["docs/a.pdf"]);
  });

  it("deletes the marker of an empty folder", async () => {
    contents = [{ Key: "docs/" }];
    const provider = new S3StorageProvider();
    await expect(provider.deleteFile("s3:docs/")).resolves.toBe(true);
    expect(deletedKeys()).toEqual(["docs/"]);
  });

  it("refuses to report success for a folder that still has files", async () => {
    contents = [{ Key: "docs/" }, { Key: "docs/a.pdf" }];
    const provider = new S3StorageProvider();
    await expect(provider.deleteFile("s3:docs/")).resolves.toBe(false);
    expect(deletedKeys()).toEqual([]);
  });

  it("refuses the bucket root", async () => {
    const provider = new S3StorageProvider();
    await expect(provider.deleteFile("s3:")).resolves.toBe(false);
    expect(commands).toEqual([]);
  });
});
