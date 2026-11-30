# BlinkWeb identity and friends implementation plan

## Purpose

This plan adds the identity and relationship layer required before BlinkWeb can safely restrict sending to friends.

The existing application already has Firebase authentication, a Cloudflare Worker, Durable Objects, private Supabase Storage image storage, Firestore mirror delivery, inbox rendering, and the camera/upload flow. This milestone adds:

- A complete authentication state model.
- Google and email account flows.
- A globally unique immutable username.
- Exact username lookup.
- Consent-based friend requests.
- Friends, unfriend, and block operations.
- Rules and tests that protect the relationship graph.
- Worker-side friendship authorization before sending a Blink.

Zustand and TanStack Query are intentionally excluded for now. React state, a small auth context, custom hooks, and plain service modules are sufficient for the current application size.

## Architectural decisions

### Ownership

| Concern | Authority |
| --- | --- |
| Sign-in credentials and provider identity | Firebase Auth |
| Authenticated request authorization | Cloudflare Worker |
| User profile and relationship metadata | Firestore |
| Blink lifecycle and image access | Durable Object |
| Image bytes | Private Supabase Storage |
| Browser auth state | Auth context and React hooks |
| Relationship fetching and mutation | Plain Firestore service modules |
| Shared validation | Zod schemas in `packages/shared` where useful |

Firestore is appropriate for profiles and relationships, but it must not become the authority for Blink expiry or image access.

### Client state without Zustand or TanStack Query

Use a small `AuthProvider` with `useContext` for:

- `loading`
- `signedOut`
- `needsUsername`
- `ready`
- Firebase user
- public profile

Keep friends, requests, and search results in the owning page or feature hook. Services must not import React. Components should never call Firebase APIs directly.

When a mutation succeeds, explicitly refresh the affected feature data or use Firestore `onSnapshot` for incoming requests. On sign-out, unsubscribe listeners and clear feature state.

### Security boundary

The browser may read and mutate only what Firestore rules permit. The Worker must still enforce the friendship relationship before creating a Blink because callers can bypass the browser.

The Worker must verify:

1. The Firebase ID token.
2. The sender identity from the verified token.
3. The recipient UID resolved from the request.
4. A current friendship between sender and recipient.
5. That neither side has blocked the other.

The browser must never be trusted to report that two users are friends.

## Scope

### Included

- Google sign-in.
- Email/password sign-up and sign-in.
- Password reset.
- Logout and auth-state restoration.
- Username claiming and validation.
- Exact username lookup.
- Friend request send, accept, decline, and cancel.
- Friends list.
- Unfriend.
- Block and unblock.
- Firestore security rules.
- Emulator-backed rules and service tests.
- Authenticated Worker friendship checks before Blink creation.

### Excluded for this milestone

- Phone authentication.
- Prefix or fuzzy search.
- Contact import.
- Username changes.
- Profile photo uploads.
- Push notifications.
- Invite links and QR codes.
- Account linking between Google and email providers.
- Zustand and TanStack Query.

## Invariants

These are non-negotiable rules for the implementation:

1. An authenticated Firebase user is not automatically application-ready.
2. A user is ready only when `users/{uid}` exists and contains a valid username.
3. A username is normalized to lowercase and trimmed before validation.
4. A username is globally unique and immutable in this milestone.
5. The client availability check is only a hint; the transaction and rules are authoritative.
6. Email and phone values are never stored in publicly readable profile documents.
7. Exact username lookup must not support collection listing or prefix enumeration.
8. Friendships require consent from both users.
9. Blocks prevent new requests and Blink sends in either direction.
10. Relationship changes that affect both sides must be atomic.
11. The Worker derives sender identity from the verified token.
12. Firestore never authorizes an image read and never decides Blink expiry.

## Data model

```text
users/{uid}
  username: string
  displayName: string
  photoURL: string | null
  createdAt: Timestamp

usernames/{normalizedUsername}
  uid: string
  createdAt: Timestamp

friendRequests/{fromUid}_{toUid}
  from: string
  to: string
  status: "pending" | "accepted" | "declined"
  createdAt: Timestamp
  updatedAt: Timestamp

friends/{ownerUid}/list/{friendUid}
  since: Timestamp

blocks/{ownerUid}/list/{blockedUid}
  createdAt: Timestamp
```

Document IDs are deterministic for direct reads and duplicate prevention. Every writable document needs an explicit schema and field allowlist in the rules.

## Auth state machine

```text
loading -> signedOut
loading -> needsUsername
loading -> ready
signedOut -> needsUsername or ready after sign-in
needsUsername -> ready after a successful username claim
any state -> signedOut after logout
```

Bootstrap behavior:

1. Subscribe to Firebase `onAuthStateChanged`.
2. If there is no Firebase user, enter `signedOut`.
3. If there is a user, subscribe to `users/{uid}`.
4. If the profile does not exist, enter `needsUsername`.
5. If the profile exists and validates, enter `ready`.
6. Do not render the login screen while the state is still `loading`.

The current `AuthPanel` can remain as a temporary sign-in surface, but authentication state should move out of the panel so all features observe the same source of truth.

## Implementation sequence

### Sequence 1: Firebase client and emulator boundary

Add Firestore initialization beside the existing Auth initialization.

- Add `VITE_USE_FIRESTORE_EMULATOR` and emulator URL configuration.
- Connect the browser only when the explicit emulator flag is enabled.
- Keep production configuration separate from emulator configuration.
- Document that the Worker currently requires signed production-format tokens.
- Use the Firebase Emulator Suite directly for rules tests.

Acceptance criteria:

- Development never writes to the production Firestore project when emulator mode is enabled.
- The browser can read and write only through the configured environment.
- Missing configuration produces a clear development error.

### Sequence 2: Auth services and state bootstrap

Create plain services and an auth context:

- Google popup sign-in.
- Redirect fallback when popups are blocked.
- Email/password sign-up.
- Email/password sign-in.
- Password reset.
- Logout.
- Firebase error mapping into stable application error codes.
- Profile subscription and auth-state transitions.

Acceptance criteria:

- Reloading a signed-in user never flashes the login screen.
- A new user reaches `needsUsername`.
- A returning user with a profile reaches `ready`.
- Logout unsubscribes listeners and clears local feature state.
- Password reset uses a neutral confirmation message.

### Sequence 3: Shared profile and username contracts

Add shared schemas for:

- Public profile.
- Username claim input.
- Friend request.
- Relationship state.
- Firestore-facing error codes.

Username rules:

- Trim and lowercase.
- Match `^[a-z0-9_]{3,20}$`.
- Reject purely numeric names.
- Reject reserved names.
- Do not derive the default username from an email address.

Acceptance criteria:

- The same normalization is used by claim, availability, and lookup.
- Invalid and reserved names are rejected consistently.
- Service functions have no React imports.

### Sequence 4: Atomic username claiming

Claim the username with one Firestore transaction that creates:

- `usernames/{username}`
- `users/{uid}`

The transaction must reject:

- Existing user profiles.
- Existing username documents.
- Conflicting ownership.
- Invalid or reserved names.

The availability check may be debounced for user feedback, but it must never be treated as authorization.

Acceptance criteria:

- Two simultaneous claims produce exactly one success.
- A claimed username cannot be overwritten or deleted by a client.
- A user cannot claim a second username.
- Profile and username documents cannot be created separately.

### Sequence 5: Strict Firestore rules

Rules must:

- Deny by default.
- Allow public profile reads only for explicitly public fields.
- Prevent email and phone fields from being added.
- Validate exact field sets and field types.
- Keep usernames immutable.
- Allow username documents to be created only with the matching user profile in the same transaction.
- Deny username listing.
- Deny user listing.
- Restrict friend-request reads to participants.
- Prevent self-requests.
- Prevent requests involving an existing block or friendship.
- Allow only the recipient to accept or decline.
- Require both friend documents for acceptance.
- Require both friend documents to be removed during unfriend.
- Require friendships and pending requests to be removed before a block is created.
- Restrict block reads and writes to the blocker.

Do not rely on UI validation for any of these rules.

Acceptance criteria:

- Every rule has a passing and failing emulator test.
- A malicious client cannot add private profile fields.
- A malicious client cannot create only one side of a friendship.
- A blocked user cannot create a request or send a Blink.

### Sequence 6: Exact username search

Implement exact lookup:

1. Normalize the entered name.
2. Read `usernames/{username}`.
3. Read the corresponding public user profile.
4. Render a generic not-found result when absent.

Do not expose collection listing, prefix search, email search, or phone search.

Acceptance criteria:

- Case and whitespace normalization are consistent.
- Unknown names render safely.
- Permission failures do not reveal private information.
- Search cannot enumerate all users through a list query.

### Sequence 7: Friend request lifecycle

Implement plain service functions for:

- Create request.
- Cancel outgoing request.
- Accept incoming request.
- Decline incoming request.
- List friends.
- List incoming requests.
- Unfriend.
- Block.
- Unblock.

Use deterministic request IDs. Accept, unfriend, and block operations must use atomic batches or transactions.

Handle simultaneous requests from both users explicitly. Accepting one should result in one friendship and remove the reverse pending request.

Acceptance criteria:

- Every relationship transition is tested.
- Duplicate requests do not create duplicate documents.
- Only the intended recipient can accept or decline.
- A block removes the relevant relationship and pending requests atomically.

### Sequence 8: Relationship UI

Add:

- Username claim screen.
- Exact username search screen.
- Relationship action button.
- Friends list.
- Incoming request list.
- Empty, loading, pending, error, and blocked states.

Use controlled forms, disabled pending actions, accessible labels, and an `aria-live` region for username availability.

Acceptance criteria:

- The auth state determines which screen is visible.
- Users cannot access the send composer before claiming a username.
- Relationship actions update the visible state after success.
- Sign-out removes the previous user’s relationship data from the screen.

### Sequence 9: Worker friendship authorization

Before `POST /blinks` creates a Blink:

1. Authenticate the Firebase ID token.
2. Resolve the recipient username to a UID if the client sends a username.
3. Read the friendship and block state through the trusted Firestore adapter.
4. Reject non-friends and blocked relationships.
5. Continue through the existing idempotent upload and Durable Object initialization flow.

The Worker must never trust a client-provided relationship status. The existing server validation, storage object-key validation, and idempotency behavior remain authoritative.

Acceptance criteria:

- A non-friend cannot send a Blink by calling the Worker directly.
- A blocked relationship cannot send in either direction.
- A friend can send using the existing authenticated flow.
- Repeated sends with the same idempotency key remain safe.

## Testing strategy

### Unit tests

- Username normalization.
- Username validation.
- Reserved-name validation.
- Firebase error mapping.
- Auth-state transitions.
- Relationship-state derivation.

### Emulator integration tests

- Concurrent username claims.
- Username immutability.
- Profile field restrictions.
- Request creation and cancellation.
- Accept and decline authorization.
- Atomic friendship creation.
- Atomic unfriend and block operations.
- Self-request rejection.
- Blocked-user rejection.
- User and username list denial.

### Browser tests

- Google sign-in and email sign-up.
- New user is routed to username claim.
- Existing user reaches the ready application.
- Username claim survives reload.
- Exact search and request lifecycle.
- Logout clears the previous account state.
- Two users can become friends and send a Blink.

## Decisions for this milestone

- Usernames remain immutable.
- Provider account linking is deferred; provider conflicts receive a clear error.
- Email verification is initially non-blocking, but should become a production sending requirement.
- App Check is deferred until the core rules and relationship flow are stable, then enabled before public production launch.
- Invite links and QR codes remain out of scope.

## Definition of done

- Auth bootstrap has no login flash and exposes the four defined states.
- Google and email sign-up lead new users to username claim.
- Username uniqueness and immutability are enforced by rules and transactions.
- Exact username lookup works without list or prefix queries.
- Friend requests, acceptance, decline, cancellation, unfriend, and block work atomically.
- Every Firestore rule has emulator coverage.
- The Worker rejects Blink sends from non-friends and blocked users.
- Existing Blink lifecycle, camera, upload, inbox, and viewer tests still pass.
- No development or test flow writes to production Firestore unintentionally.
- The two-user end-to-end flow passes against the emulator/staging setup.
