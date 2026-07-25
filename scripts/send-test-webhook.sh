#!/usr/bin/env bash
set -euo pipefail

# Sends a correctly-signed test webhook to a running instance of this
# service. Bash + curl + openssl (no Node toolchain required) so it can be
# run by an operator against a deployed instance from any box that has
# those three tools, not just a dev machine with this repo checked out.
#
# Usage:
#   WEBHOOK_SECRET=... ./scripts/send-test-webhook.sh [target-url]
#
# target-url defaults to http://localhost:8080/webhooks/test-source

TARGET_URL="${1:-http://localhost:8080/webhooks/test-source}"

if [[ -z "${WEBHOOK_SECRET:-}" ]]; then
  echo "Error: WEBHOOK_SECRET must be set in the environment (same value the server uses)." >&2
  exit 1
fi

# Built once and reused verbatim for both signing and sending — any
# re-serialization (different whitespace, key order) would produce a body
# whose bytes no longer match what was signed, and the signature would
# never verify.
PAYLOAD='{"id":"evt_test_1","type":"test.event","data":{"hello":"world"}}'
TIMESTAMP=$(date +%s)

SIGNATURE=$(printf '%s' "${TIMESTAMP}.${PAYLOAD}" \
  | openssl dgst -sha256 -hmac "$WEBHOOK_SECRET" -r \
  | awk '{print $1}')

echo "POST ${TARGET_URL}"
echo "X-Timestamp: ${TIMESTAMP}"
echo "X-Signature-256: sha256=${SIGNATURE}"
echo

curl -sS -i -X POST "$TARGET_URL" \
  -H "Content-Type: application/json" \
  -H "X-Timestamp: ${TIMESTAMP}" \
  -H "X-Signature-256: sha256=${SIGNATURE}" \
  --data "$PAYLOAD"
echo
