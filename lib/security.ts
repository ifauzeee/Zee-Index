import { timingSafeEqual } from "node:crypto";

/** Compare secrets without revealing where, or at what length, they differ. */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  const length = Math.max(left.length, right.length);
  const same = timingSafeEqual(
    Buffer.concat([left], length),
    Buffer.concat([right], length),
  );
  return same && left.length === right.length;
}
