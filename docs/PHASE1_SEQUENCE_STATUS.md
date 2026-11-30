# Phase 1 sequence status

## Sequences 8-14

| Sequence | Scope | Status |
| --- | --- | --- |
| 8 | Idempotent send | Implemented and covered by Durable Object tests. |
| 9 | Unopened expiration | Implemented with a Durable Object alarm and expiry cleanup; covered by state-machine and Durable Object tests. |
| 10 | Firestore mirror and outbox | Implemented with transactional outbox writes, alarm-driven processing, exponential retry, and completion marking; covered by adapter and Durable Object tests. |
| 11 | Browser inbox and viewer | Implemented with typed API calls, claim/image/ack/close flow, countdown, and object-URL cleanup. Build and type checks pass. |
| 12 | Observability | Implemented with safe request IDs, response correlation headers, request timing logs, and error metadata. No tokens or image data are logged. |
| 13 | Verification | Automated verification passes. Live Firestore inbox verification and full browser/Cloudflare smoke testing remain environment-dependent. |
| 14 | Documentation and decisions | Updated the codebase manual, deferred-work list, viewer notes, and added architecture decision records. |

## Verification run

- `npm.cmd test`: 40 passed, 0 failed.
- `npm.cmd run typecheck`: passed.
- `npm.cmd run lint`: passed.
- `npm.cmd run build`: passed.
- `git diff --check`: passed; Git reported only existing LF/CRLF normalization warnings.

## Remaining operational checks

1. Confirm the Firestore composite index is usable by the service account through
   the REST query, not only visible in the Firebase Console.
2. Run the browser flow with two Firebase users: sender upload, recipient inbox,
   claim, image read, acknowledgement, countdown, and close.
3. Confirm the Worker deployment has the Durable Object migration and Supabase Storage configuration,
   CORS origins, and internal secret configured.
