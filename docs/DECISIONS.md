# BlinkWeb decision records

## Phase 1: lifecycle ownership and delivery

### Durable Objects remain authoritative

Each Blink has one Durable Object. Its storage owns lifecycle state, expiry
deadlines, claim-token hashes, and cleanup status. Firestore is only a queryable
mirror for the recipient inbox; it must never authorize image access or decide
whether a Blink has expired.

### Alarm-driven mirror instead of a queue

The project uses Durable Object alarms to process pending Firestore outbox entries
with exponential backoff. This keeps the practice project small and avoids a
second delivery service. Cloudflare Queues remain a scale-up option if mirror
volume or retry pressure justifies the operational cost.

### Idempotent send identity

The Worker derives the Blink ID from the authenticated sender ID and the client
idempotency key. Repeating the same request returns the existing Blink; reusing
the key with different recipient or duration data returns a conflict.

### Narrow image authorization

The browser must present both a verified Firebase identity and the short-lived
opaque image token. The token is sent in `X-Image-Token`, while Firebase remains
in the `Authorization` header. This avoids competing values in one header and
allows the Worker to authorize the private Supabase Storage read through the Durable Object.

### Request observability

The API accepts a safe `X-Request-ID` or generates one, returns it, and logs only
request metadata: method, path, status, duration, and correlation ID. Tokens,
private keys, image bytes, and request bodies are intentionally excluded.

## Deferred production decisions

- Whether the alarm-driven mirror should become a Cloudflare Queue consumer.
- Rate limits, content inspection, and dead-letter repair workflows.
- Metrics export beyond structured Worker logs.
