# BlinkWeb deferred updates

This document records improvements that are intentionally outside the current implementation step. It prevents unfinished work from being forgotten while keeping the active codebase focused.

## Phase 1 follow-up work

- Add a recipient inbox read model backed by the Firestore mirror.
- Add browser send, inbox, and viewer flows.
- Add integration tests against the Firebase and Cloudflare emulators.
- Add reconciliation tooling for outbox entries that remain pending for too long.
- Add metrics for mirror latency, retry counts, and permanent failures.
- Review Firestore indexes after the inbox query shape is finalized.
- Add a documented secret-rotation procedure for the Firestore service account.
- Decide whether the alarm-driven mirror should be replaced by Cloudflare Queues at higher volume.

## Production hardening

- Add request timeouts and retry classification for Firestore REST calls.
- Add a dead-letter or operator-repair workflow for permanently failing entries.
- Add rate limits for upload and lifecycle endpoints.
- Add content inspection and stronger image validation before accepting uploads.
- Add deployment checks that reject missing production secrets.
- Add structured logging and request correlation IDs without logging tokens or image data.
- Review service-account permissions and restrict them to the required Firestore database.

## Deliberately not included yet

- Firebase Cloud Functions.
- Cloudflare Queues.
- Stories, conversations, and notifications.
- Firestore as the authoritative Blink lifecycle store.
