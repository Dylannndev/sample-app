import { createHmac, timingSafeEqual } from 'node:crypto';

export type SignatureVerificationResult =
  | { ok: true }
  | { ok: false; reason: string };

const SIGNATURE_PATTERN = /^sha256=([0-9a-f]{64})$/i;

/**
 * Verifies a webhook request's HMAC-SHA256 signature and timestamp freshness.
 *
 * Signature = HMAC-SHA256(secret, `${timestamp}.${rawBody}`), hex-encoded,
 * sent as `sha256=<hex>`. Binding the timestamp into the signed string (not
 * just checking it separately) means an attacker can't replay an old body
 * with a freshly-forged timestamp without also forging a new signature.
 */
export function verifyWebhookSignature(
  rawBody: Buffer,
  timestampHeader: string | string[] | undefined,
  signatureHeader: string | string[] | undefined,
  secret: string,
  replayWindowSeconds: number,
): SignatureVerificationResult {
  if (typeof timestampHeader !== 'string') {
    return { ok: false, reason: 'missing_timestamp' };
  }
  if (typeof signatureHeader !== 'string') {
    return { ok: false, reason: 'missing_signature' };
  }

  const signatureMatch = SIGNATURE_PATTERN.exec(signatureHeader);
  if (!signatureMatch) {
    return { ok: false, reason: 'malformed_signature' };
  }

  // Reject anything that isn't a plain non-negative integer string.
  // Number("123abc") is NaN (caught anyway), but Number("1e5") or
  // Number(" 123") would silently parse — this regex closes that gap.
  if (!/^\d+$/.test(timestampHeader)) {
    return { ok: false, reason: 'invalid_timestamp' };
  }

  const timestamp = Number(timestampHeader);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > replayWindowSeconds) {
    return { ok: false, reason: 'timestamp_out_of_window' };
  }

  const expectedHex = createHmac('sha256', secret)
    .update(`${timestampHeader}.${rawBody.toString('utf8')}`)
    .digest('hex');

  const expectedBuffer = Buffer.from(expectedHex, 'hex');
  const providedBuffer = Buffer.from(signatureMatch[1] as string, 'hex');

  // timingSafeEqual throws on mismatched lengths rather than returning
  // false, so guard explicitly. This length check is not itself a timing
  // leak: signature encoding length is fixed/public (always 64 hex chars
  // once the regex above matches), not secret-dependent.
  if (expectedBuffer.length !== providedBuffer.length) {
    return { ok: false, reason: 'signature_mismatch' };
  }

  // A naive `===`/byte-loop comparison short-circuits on the first
  // differing byte, so response time leaks how many leading bytes were
  // correct — an attacker can binary-search the valid signature one byte
  // at a time. timingSafeEqual always walks the full buffer.
  if (!timingSafeEqual(expectedBuffer, providedBuffer)) {
    return { ok: false, reason: 'signature_mismatch' };
  }

  return { ok: true };
}
