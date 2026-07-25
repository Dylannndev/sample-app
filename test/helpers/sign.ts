import { createHmac } from 'node:crypto';

// Deliberately reimplemented here rather than importing
// src/security/hmac.ts's verifyWebhookSignature — tests should compute the
// expected signature independently of the code under test, otherwise a bug
// in the signing formula could pass its own tests trivially.
export function signPayload(
  secret: string,
  rawBody: string,
  timestamp: number | string = Math.floor(Date.now() / 1000),
): { timestampHeader: string; signatureHeader: string } {
  const signature = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  return {
    timestampHeader: String(timestamp),
    signatureHeader: `sha256=${signature}`,
  };
}
