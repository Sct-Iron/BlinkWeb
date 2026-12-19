# Profile API and storage setup

Profile reads and mutations are mediated by the authenticated Worker. The browser cannot read, create, update, or delete `users` or `usernames` documents directly.

## Worker routes

- `POST /profile/initialize` creates the profile shell from the verified Firebase identity. It is idempotent.
- `GET /profile/public/:uid` returns the public profile fields for one user.
- `GET /profile/public/lookup?username=...` resolves an exact normalized username to public profile fields.
- `GET /profile/me` returns only the authenticated user’s profile.
- `GET /profile/username/availability?username=...` performs an exact, normalized availability check.
- `PATCH /profile/username` changes the username through an atomic reservation/profile update and sets the display name to that normalized username. This remains true for Google sign-ins; provider display names are not used as BlinkWeb profile names.

All profile routes require a Firebase ID token. Profile avatars are generated from the first character of the username; profile photo upload and retrieval are not supported.

## Supabase setup

Run `supabase/storage.sql` in the Supabase SQL editor. It creates the private `blink-media` bucket used for Blink and Story media.

Keep `SUPABASE_SERVICE_ROLE_KEY` as a Worker secret. Never add it to a `VITE_` variable or browser bundle.
