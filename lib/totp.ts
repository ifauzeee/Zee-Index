import { verify } from "otplib";
import { consumeRecoveryCode } from "@/lib/credentials";
import { kv } from "@/lib/kv";

const STEP_SECONDS = 30;

/**
 * Check a TOTP code and accept each code at most once per user (Z2-21).
 * A code stays valid for its whole time step, so without this a code seen
 * over a shoulder or in a proxy log could be replayed within that window.
 * `incr` is atomic, so two concurrent requests with the same code cannot
 * both succeed.
 */
export async function verifyTotpOnce(
  email: string,
  token: string,
  secret: string,
): Promise<boolean> {
  // Read the clock once so verification and the replay key cannot land on
  // different steps when a request arrives right on a step boundary.
  const step = Math.floor(Date.now() / 1000 / STEP_SECONDS);

  const result = await verify({
    secret,
    token,
    period: STEP_SECONDS,
    epoch: step * STEP_SECONDS,
  });
  if (!result.valid) return false;

  const key = `2fa:used:${email.toLowerCase().trim()}:${step}`;
  const uses = await kv.incr(key);
  if (uses === 1) {
    await kv.expire(key, STEP_SECONDS * 4);
  }
  return uses === 1;
}

/** Accept a 6-digit app code or a 10-digit recovery code, each only once. */
export async function verifySecondFactor(
  email: string,
  token: string,
  secret: string,
): Promise<boolean> {
  return /^\d{10}$/.test(token)
    ? consumeRecoveryCode(email, token)
    : verifyTotpOnce(email, token, secret);
}
