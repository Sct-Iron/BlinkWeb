# Profile API and storage setup

Profile reads and mutations are mediated by the authenticated Worker. The browser cannot read, create, update, or delete `users` or `usernames` documents directly.

## Worker routes

- `POST /profile/initialize` creates the profile shell from the verified Firebase identity. It is idempotent.
- `GET /profile/public/:uid` returns the public profile fields for one user.
- `GET /profile/public/lookup?username=...` resolves an exact normalized username to public profile fields.
- `GET /profile/me` returns only the authenticated user’s profile.
- `GET /profile/username/availability?username=...` performs an exact, normalized availability check.
- `PATCH /profile/username` changes the username through an atomic reservation/profile update.
- `POST /profile/avatar/upload` returns a ten-minute signed upload URL for a server-generated path.
- `POST /profile/avatar/confirm` downloads the private object through the Worker, validates its binary signature, and then stores the path in Firestore.
- `DELETE /profile/avatar` removes the profile reference and deletes the private object.
- `GET /profile/avatar` streams the authenticated user’s private avatar through the Worker.

The avatar response is returned by the Worker rather than a public Supabase URL. The deployed frontend origin must therefore be present in `CORS_ORIGINS` (alongside the local origin when needed). The browser should never request the private Supabase bucket directly.

All routes require a Firebase ID token. Avatar paths are constrained to `avatars/{uid}/avatar-{randomId}` and the bucket is private.

## Supabase setup

Run `supabase/storage.sql` in the Supabase SQL editor. It creates the private `blink-avatars` bucket in addition to the existing `blink-media` bucket. Add this Worker variable:

```text
SUPABASE_AVATAR_BUCKET=blink-avatars
```

Keep `SUPABASE_SERVICE_ROLE_KEY` as a Worker secret. Never add it to a `VITE_` variable or browser bundle.

The avatar validator checks the file signature using `file-type` and enforces the five-megabyte limit. Signature detection is not a complete decoder, malware scanner, or guarantee that a file is safe.
