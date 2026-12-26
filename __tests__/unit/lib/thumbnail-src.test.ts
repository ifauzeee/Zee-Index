import { expect, it } from "vitest";
import { getThumbnailSrc } from "@/lib/utils";

const song = {
  name: "a & b.mp3",
  id: "local-storage:a & b.mp3",
  mimeType: "audio/mpeg",
  modifiedTime: "2026-01-01",
};

it("points songs at their cover, with the share token when there is one", () => {
  expect(getThumbnailSrc(song, 320, "tok")).toBe(
    "/api/audio-cover?fileId=local-storage%3Aa+%26+b.mp3&v=2026-01-01&share_token=tok",
  );
});

it("leaves source code to its language label, even when Drive has a preview", () => {
  const code = {
    ...song,
    name: "main.py",
    mimeType: "text/x-python",
    thumbnailLink: "https://lh3.googleusercontent.com/x=s220",
  };
  expect(getThumbnailSrc(code, 320)).toBe(undefined);
});

it("resizes an existing thumbnail and leaves other files to the icon", () => {
  const link = "https://lh3.googleusercontent.com/x=s220";
  expect(getThumbnailSrc({ ...song, thumbnailLink: link }, 320)).toBe(
    "https://lh3.googleusercontent.com/x=s320",
  );
  expect(getThumbnailSrc({ ...song, mimeType: "text/plain" }, 320)).toBe(
    undefined,
  );
  expect(getThumbnailSrc({ ...song, uploadStatus: "uploading" }, 320)).toBe(
    undefined,
  );
});
