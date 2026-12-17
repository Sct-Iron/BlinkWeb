# Profile API and storage setup

Profile mutations are intentionally handled by the authenticated Worker. The browser may read profile documents for exact username search, but it cannot create, update, or delete `users` or `usernames` documents directly.

## Worker routes

- `POST /profile/initialize` creates the profile shell from the verified Firebase identity. It is idempotent.
- `GET /profile/me` returns only the authenticated user’s profile.
- `GET /profile/username/availability?username=...` performs an exact, normalized availability check.
- `PATCH /profile/username` claims the username once. A later change is rejected because usernames are immutable.
- `POST /profile/avatar/upload` returns a ten-minute signed upload URL for a server-generated path.
- `POST /profile/avatar/confirm` downloads the private object through the Worker, validates its binary signature, and then stores the path in Firestore.
- `DELETE /profile/avatar` removes the profile reference and deletes the private object.

All routes require a Firebase ID token. Avatar paths are constrained to `avatars/{uid}/avatar-{randomId}` and the bucket is private.

## Supabase setup

Run `supabase/storage.sql` in the Supabase SQL editor. It creates the private `blink-avatars` bucket in addition to the existing `blink-media` bucket. Add this Worker variable:

```text
SUPABASE_AVATAR_BUCKET=blink-avatars
```

Keep `SUPABASE_SERVICE_ROLE_KEY` as a Worker secret. Never add it to a `VITE_` variable or browser bundle.

The avatar validator checks the file signature using `file-type` and enforces the five-megabyte limit. Signature detection is not a complete decoder, malware scanner, or guarantee that a file is safe.
