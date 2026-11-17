# BlinkWeb deferred updates

This document records improvements that are intentionally outside the current implementation step. It prevents unfinished work from being forgotten while keeping the active codebase focused.

## Phase 1 follow-up work

- Add integration tests against the Firebase and Cloudflare emulators.
- Add reconciliation tooling for outbox entries that remain pending for too long.
- Add metrics for mirror latency, retry counts, and permanent failures.
- Confirm the Firestore composite index is enabled in the target project before deployment.
- Add a documented secret-rotation procedure for the Firestore service account.
- Decide whether the alarm-driven mirror should be replaced by Cloudflare Queues at higher volume.

## Phase 4 camera follow-up work

- Add automated tests for camera-hook lifecycle behavior and MediaStream track cleanup.
- Run and document the complete manual camera test matrix on at least one desktop and one mobile browser.

## Phase 5 editor follow-up work

- Decide whether interrupted editor drafts should be recoverable after a browser refresh. The current editor intentionally keeps the source image, edits, and caption in memory, so refreshing discards the draft and avoids persisting sensitive photos. If recovery is added later, use explicit IndexedDB storage with expiration, cleanup, and a clear discard policy; do not silently persist images.
- Add a manual test covering refresh during editing and confirm that no stale object URLs, camera streams, or draft data remain.

## Production hardening

- Add request timeouts and retry classification for Firestore REST calls.
- Add a dead-letter or operator-repair workflow for permanently failing entries.
- Add rate limits for upload and lifecycle endpoints.
- Add content inspection and stronger image validation before accepting uploads.
- Add deployment checks that reject missing production secrets.
- Export structured request logs and correlation IDs to a durable observability system.
- Review service-account permissions and restrict them to the required Firestore database.

## Deliberately not included yet

- Firebase Cloud Functions.
- Cloudflare Queues.
- Stories, conversations, and notifications.
- Firestore as the authoritative Blink lifecycle store.
