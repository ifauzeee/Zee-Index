import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import { COVER_READ_BYTES, extractAudioCover } from "@/lib/audio-cover";
import { ERROR_MESSAGES, REDIS_KEYS, REDIS_TTL } from "@/lib/constants";
import { getAccessToken } from "@/lib/drive";
import { kv } from "@/lib/kv";
import { logger } from "@/lib/logger";
import {
  prepareGoogleDriveUrl,
  validateDownloadRequest,
} from "@/lib/services/download";
import { getAnyFileDetails, getDownloadStream } from "@/lib/storage";
import { isProviderId } from "@/lib/storage/providers";
import type { ZeeFile } from "@/types/storage";

export const dynamic = "force-dynamic";

const NO_COVER = "none";
const READ_TIMEOUT_MS = 20_000;
const MAX_PARALLEL_READS = 4;

let activeReads = 0;
const waitingReads: (() => void)[] = [];

/** A folder of songs asks for every cover at once; read a few at a time. */
async function withReadSlot<T>(read: () => Promise<T>): Promise<T> {
  if (activeReads >= MAX_PARALLEL_READS) {
    await new Promise<void>((resolve) => waitingReads.push(resolve));
  } else {
    activeReads++;
  }
  try {
    return await read();
  } finally {
    const next = waitingReads.shift();
    if (next) next();
    else activeReads--;
  }
}

/** The start of the file, or null when the storage could not serve it. */
async function openFileStart(
  file: ZeeFile,
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array> | null> {
  const range = `bytes=0-${COVER_READ_BYTES - 1}`;
  if (file.id.startsWith("local-storage:") || isProviderId(file.id)) {
    return (await getDownloadStream(file.id, range))?.stream ?? null;
  }

  const response = await fetch(prepareGoogleDriveUrl(file.id, file).url, {
    headers: {
      Authorization: `Bearer ${await getAccessToken()}`,
      Range: range,
    },
    cache: "no-store",
    signal,
  });
  if (response.ok) return response.body;
  await response.body?.cancel();
  logger.warn(
    { fileId: file.id, status: response.status },
    "[AudioCover] Google Drive refused the file",
  );
  return null;
}

export const GET = createPublicRoute(
  async ({ request }) => {
    const { context, error } = await validateDownloadRequest(request);
    if (error) {
      return NextResponse.json(
        { error: error.error },
        { status: error.status },
      );
    }

    const file = await getAnyFileDetails(context.fileId);
    if (!file) {
      return NextResponse.json(
        { error: ERROR_MESSAGES.FILE_NOT_FOUND },
        { status: 404 },
      );
    }

    const cacheKey = `${REDIS_KEYS.AUDIO_COVER}${file.id}:${file.modifiedTime}`;
    let cover = file.mimeType.startsWith("audio/")
      ? await kv.get<string>(cacheKey)
      : NO_COVER;

    if (!cover) {
      cover = await withReadSlot(async () => {
        const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
        const stream = await openFileStart(file, signal);
        if (!stream) return null;
        const image = await extractAudioCover(stream, file.mimeType);
        // A slow storage says nothing about the file, so do not remember it.
        if (!image && signal.aborted) return null;
        const result = image?.toString("base64") ?? NO_COVER;
        await kv.set(cacheKey, result, { ex: REDIS_TTL.AUDIO_COVER });
        return result;
      });
    }

    if (!cover) {
      return NextResponse.json(
        { error: "Could not read the file." },
        { status: 502 },
      );
    }

    const headers = { "Cache-Control": "private, max-age=86400" };
    // An empty answer makes <img> fall back to the icon without the console
    // error a 404 leaves for every song that has no cover.
    if (cover === NO_COVER) return new Response(null, { status: 204, headers });
    return new Response(new Uint8Array(Buffer.from(cover, "base64")), {
      headers: { ...headers, "Content-Type": "image/webp" },
    });
  },
  { rateLimit: false, permission: "files:read" },
);
