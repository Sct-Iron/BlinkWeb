# BlinkWeb Phase 8 — 24-hour Stories Implementation Plan

## Purpose

Add ephemeral photo Stories that can be created from the existing camera or file flow, edited locally, posted after confirmation, viewed by authorized users, and removed after 24 hours.

Stories are a separate domain from Blinks. They should reuse shared authentication, image validation, the editor output, private Supabase Storage, Firestore metadata, and existing observability patterns without reusing the Blink lifecycle state machine.

```text
camera or file
  → canvas editor
  → Story upload
  → Supabase media + Firestore metadata
  → authorized Story list
  → authorized Story viewer
  → server-side expiry
  → retryable Supabase cleanup
```

## Prerequisite: identity and friends authorization

Story visibility is friends-only. Before implementing Story routes, complete the identity and friends plan in `docs/AUTH_USERNAME_FRIENDS_PLAN.md`:

- Stable user profiles and immutable usernames.
- Exact username lookup.
- Friend request lifecycle.
- Friends, unfriend, and block operations.
- Firestore rules protecting relationship data.
- Worker-side relationship authorization.

The browser must never be trusted to report that two users are friends. The Worker must enforce Story visibility using the verified Firebase identity and trusted relationship data. There is no temporary public or authenticated-user fallback in this phase.

## Story record

Use Firestore metadata at `stories/{storyId}` and keep image bytes in the private `blink-media` Supabase bucket.

```ts
interface StoryRecord {
  storyId: string
  ownerId: string
  objectKey: string
  contentType: 'image/jpeg' | 'image/png' | 'image/webp'
  sizeBytes: number
  audience: 'FRIENDS'
  createdAt: number
  expiresAt: number
  status: 'ACTIVE' | 'EXPIRED'
  cleanupStatus: 'PENDING' | 'COMPLETE'
  cleanupAttempts: number
  nextCleanupAt: number
  idempotencyKey: string
  version: number
}
```

Use integer millisecond timestamps consistently with the existing codebase. Generate the storage key on the Worker:

```text
stories/{ownerId}/{storyId}/image
```

Never accept an arbitrary object key, owner ID, status, or expiry time from the browser.

## Implementation sequences

### 8.1 — Shared contracts

Add strict shared Zod schemas for:

- Story status and cleanup status.
- Story audience.
- Story creation request and response.
- Story list item and list response.
- Story image-access response.
- Cleanup metadata.

Do not expose storage keys, cleanup internals, or sensitive server errors to the client.

### 8.2 — Story creation route

Add an authenticated Worker route:

```text
POST /stories
```

The Worker must:

1. Verify the Firebase ID token.
2. Derive `ownerId` from the verified token.
3. Parse and validate the multipart image.
4. Accept only JPEG, PNG, and WebP.
5. Enforce the existing 10 MB limit.
6. Validate the idempotency key.
7. Derive a deterministic Story ID.
8. Return an existing matching Story for a retry.
9. Return `409 Conflict` for conflicting idempotency reuse.
10. Upload the image to Supabase Storage.
11. Create Firestore metadata with a 24-hour expiry.
12. Return the Story ID and expiry time.

The browser must not provide `ownerId`, `createdAt`, `expiresAt`, `status`, or `objectKey`.

### 8.3 — Partial-failure handling

Supabase Storage and Firestore are not one transaction. Use compensating cleanup:

```text
upload Supabase object
  → write Firestore metadata
  → return success
```

If metadata creation fails, attempt to delete the uploaded Supabase object and return a retryable error. If metadata exists but the object is missing, report an inconsistency and do not silently create a duplicate.

### 8.4 — Story listing

Add:

```text
GET /stories
```

The route must authenticate the caller, apply the audience policy, exclude records where `expiresAt <= serverNow`, return a bounded number of items, and sort newest first.

The client must not submit an arbitrary owner ID to list another user’s Stories. Use a bounded query and perform final expiry filtering on the Worker where necessary.

### 8.5 — Story image access

Add:

```text
GET /stories/:storyId/image
```

The Worker must authenticate the caller, load the metadata, check server-side expiry, enforce audience authorization, read the server-controlled Supabase object, and stream the image with `Cache-Control: no-store`.

The Supabase bucket must remain private. Do not return public Supabase URLs.

### Owner deletion before expiry

Add an authenticated owner-only route:

```text
DELETE /stories/:storyId
```

The Worker must verify the Firebase ID token, derive the caller identity from it, and load the Story metadata. It must return `404` when the Story does not exist and `403` when the caller is not the owner.

For an active Story, deletion must atomically mark the record as `EXPIRED` with `cleanupStatus: 'PENDING'`. This immediately denies subsequent image requests, even if physical deletion has not completed. The Worker then attempts Supabase deletion through the same cleanup path used by natural expiration, marks cleanup complete only after deletion succeeds, and schedules a retry when deletion fails.

Deletion must be idempotent. Repeating the request for an already-expired Story owned by the caller must not recreate the Story or create duplicate cleanup work. Keep metadata until object deletion succeeds so failed cleanup remains discoverable and retryable. The client must never delete directly from Supabase or delete another user's Story.

### 8.6 — Expiry and cleanup

Separate access expiry from physical cleanup:

```text
access expiry = reject reads immediately after expiresAt
media cleanup = eventually delete the Supabase object
```

For the first implementation, use a scheduled Worker cleanup job rather than one Durable Object per Story.

Cleanup should mark expired records as pending, attempt Supabase deletion, mark successful deletions complete, and retry failures using `cleanupAttempts` and `nextCleanupAt`.

Do not remove metadata before successful Supabase deletion, otherwise an orphaned object may become difficult to locate and repair.

Natural expiration and owner-requested deletion must share the same cleanup implementation. The only difference is what causes the record to become `EXPIRED`.

### 8.7 — Editor and composer integration

After editing, allow the user to:

- Send as a Blink.
- Post to Story.
- Discard.

The editor remains unaware of Stories. The composition layer converts the editor Blob into a File, chooses the destination, uses a separate Story idempotency key, and clears temporary state only after successful posting or discard.

### 8.8 — Story tray and viewer

Create a feature structure such as:

```text
apps/web/src/features/stories/
  StoryComposer.tsx
  StoryTray.tsx
  StoryViewer.tsx
  storyClient.ts
  storyTypes.ts
```

Support loading, empty, error, retry, selection, and expired states. Start with manual refresh rather than realtime listeners.

The viewer should fetch the image as a Blob, create an object URL, display the remaining time, and revoke the URL on close, expiry, image failure, replacement, and unmount.

The client countdown is presentation only. Server-side expiry remains authoritative.

View tracking is deferred unless explicitly required. If added later, use deterministic records such as `storyViews/{storyId}_{viewerId}`.

## Testing strategy

### Contract tests

Cover valid and invalid Story records, MIME types, expiry values, cleanup states, audience values, and strict payload handling.

### Worker tests

Cover unauthenticated creation, missing or oversized images, unsupported formats, invalid idempotency keys, successful creation, matching retries, conflicting retries, Supabase/Firestore partial failures, unauthorized lists, expired lists, unauthorized reads, expired reads, missing Supabase objects, and response headers.

### Cleanup tests

Cover expiry marking, owner-requested deletion, unauthorized deletion, idempotent repeated deletion, successful deletion, failed deletion, retry scheduling, active-record protection, and access denial while cleanup is pending.

### Browser tests

Cover editor-to-Story flow, confirmation before upload, failed-post preservation, idempotent retry, owner deletion, unauthorized deletion, successful cleanup, tray states, viewer object URL cleanup, viewer expiry, and refresh during creation or viewing.

## Security requirements

- Authenticate every Story route.
- Derive identity from the verified Firebase token.
- Enforce audience authorization in the Worker.
- Keep Supabase Storage private.
- Generate object keys server-side.
- Check expiry using server time.
- Allow only the Story owner to request early deletion.
- Make early deletion immediately deny media access and reuse retryable cleanup.
- Keep cleanup fields server-controlled.
- Do not log Firebase tokens, image tokens, private keys, image bytes, or multipart bodies.
- Add rate limits before production launch.

## Verification gate

Run:

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
```

Then manually verify:

1. Create a Story from a selected image.
2. Create a Story from a camera capture.
3. Edit before posting.
4. Confirm no upload occurs before confirmation.
5. Confirm the Story appears in the tray.
6. Open it from another authorized account.
7. Attempt access from an unauthorized account.
8. Confirm expired Stories disappear from listings.
9. Confirm expired image access returns `410`.
10. Confirm Supabase cleanup succeeds.
11. Force cleanup failure and verify retry behavior.
12. Delete an active Story as its owner and confirm it disappears immediately.
13. Confirm another user cannot delete or access that Story.
14. Repeat the delete request and confirm it is idempotent.
15. Refresh during Story creation and viewing.
16. Confirm temporary object URLs and state are cleaned up.

## Definition of done

Phase 8 is complete when Stories can be created from the existing capture/editor flow, owners can delete them before expiry, uploads and deletion are authenticated and idempotent, visibility is enforced server-side, Supabase Storage remains private, expired or deleted Stories cannot be read, cleanup is retryable, viewer resources are released, automated checks pass, and two-account manual verification succeeds.

The architectural boundary is:

```text
Firestore discovers Stories.
The Worker authorizes Stories.
Supabase Storage stores Story media.
Server time controls expiry.
Cleanup is eventual but retryable.
```
