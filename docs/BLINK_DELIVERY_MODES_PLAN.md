# BlinkWeb: Friend Delivery and Share-Link Plan

## Objective

Allow an authenticated sender to choose between two Blink delivery modes:

1. Send the Blink to an existing friend.
2. Create a shareable link that a recipient can open without a BlinkWeb account.

Both modes must use the existing Cloudflare Worker, Durable Object lifecycle, Firebase Authentication, Firestore mirroring, and private Supabase Storage architecture.

The existing lifecycle remains authoritative:

```text
DELIVERED → CLAIMED → OPENED → EXPIRED
```

## Current architecture

The current implementation provides:

- Authenticated Blink creation through `POST /blinks`.
- Mutual-friend authorization through `authorizeBlinkRecipient`.
- Durable Object state management for individual Blinks.
- Private Supabase media storage.
- Short-lived image access tokens.
- Authenticated inbox and viewer routes.

The current limitation is that `recipientId` is mandatory and every viewer must be authenticated.

## Delivery modes

```ts
type BlinkDeliveryMode = 'FRIEND' | 'LINK'
```

### Friend mode

- Requires `recipientId`.
- The Worker verifies that the sender and recipient are mutual friends.
- The recipient signs in to view the Blink.
- The Blink appears in the recipient's inbox.
- Existing friend authorization and lifecycle behavior remain unchanged.

### Link mode

- Does not require `recipientId`.
- The Worker generates a cryptographically random share token.
- Only a hash of the token is stored in the Durable Object.
- The sender receives a URL such as:

```text
https://blink-web01.vercel.app/blink/{blinkId}/{shareToken}
```

- The recipient can open the link without an account.
- The link token authorizes claim and viewing.
- The Blink does not appear in an inbox.
- Existing expiration, closure, and cleanup rules remain active.

A link token is a bearer credential. Anyone who obtains it may be able to view the Blink.

## Stage 1: Shared contracts

Update `packages/shared/src/contracts.ts`:

- Add `blinkDeliveryModeSchema`.
- Make `recipientId` optional only for link delivery.
- Add delivery-mode fields to Blink creation requests and responses.
- Add an optional `shareUrl` to the creation response.

Example response shape:

```ts
{
  blinkId: string
  deliveryMode: 'FRIEND' | 'LINK'
  shareUrl?: string
}
```

Validation rules:

- `FRIEND` requires `recipientId`.
- `LINK` rejects `recipientId`.
- Duration and idempotency rules remain unchanged.

Update shared contract tests for both modes and invalid combinations.

## Stage 2: Durable Object state

Extend the Blink record with:

- `deliveryMode`.
- Optional `recipientId`.
- `shareTokenHash` for link Blinks.
- Optional link-token expiration metadata if required by the final policy.

The Durable Object remains authoritative.

For friend Blinks, actor validation continues to compare the authenticated actor with `recipientId`.

For link Blinks, the Worker passes the submitted share token to the Durable Object, which validates its hash before allowing the operation.

The core lifecycle state machine should not be rewritten.

## Stage 3: Worker creation route

Update `POST /blinks` in `apps/api/src/index.ts`.

### Friend delivery

1. Validate `recipientId`.
2. Verify mutual friendship and block boundaries.
3. Initialize the existing friend Blink.

### Link delivery

1. Confirm that the sender is authenticated.
2. Generate a high-entropy random share token.
3. Hash the token before persistence.
4. Store only the hash in the Durable Object.
5. Return the share URL.
6. Never log the raw token or complete share URL.

The token must not be based on a UID, username, timestamp, or predictable Blink ID.

## Stage 4: Link viewer routes

Add public link routes separate from authenticated inbox routes:

```text
GET  /blink/:blinkId/:shareToken
POST /blinks/:blinkId/link/claim
GET  /blinks/:blinkId/link/image
POST /blinks/:blinkId/link/ack
POST /blinks/:blinkId/link/close
```

The frontend will render a dedicated anonymous `BlinkLinkViewer` for the public link route.

The Worker must:

- Validate the share token.
- Ask the Durable Object to authorize the operation.
- Issue the existing short-lived image token.
- Stream private media through the Worker.
- Reject invalid, expired, or reused tokens.

No Supabase public URL may be returned.

## Stage 5: Frontend sending UI

Update `apps/web/src/features/send/BlinkComposer.tsx`.

After editing, present two clear choices:

- **Send to a friend**
- **Share as a link**

### Friend mode controls

- Friend selector.
- Viewing duration.
- Send button.

### Link mode controls

- Viewing duration.
- Create-link button.
- Copy-link button.
- Native share button where supported.
- Clear warning that anyone with the link may view the Blink.

Both modes must use the final edited image and existing idempotency behavior.

## Stage 6: Frontend routing

Update pathname handling in `apps/web/src/app/App.tsx` to support:

```text
/blink/:blinkId/:shareToken
```

This route must be accessible without Firebase Authentication.

It must not render the authenticated workspace or redirect an unauthenticated recipient to `/auth`.

## Stage 7: Security and privacy

Implement the following protections:

- High-entropy random share tokens.
- Hashed token storage.
- No token logging.
- `Cache-Control: no-store`.
- `Referrer-Policy: no-referrer`.
- No permanent media URLs.
- No link token persistence in Firestore.
- Server-side expiration enforcement.
- Safe errors that do not expose internal state.
- Rate limiting for claim and image requests.
- Protection against token guessing and excessive claim attempts.

Use path-based tokens instead of query parameters to reduce accidental URL leakage through referrers.

## Stage 8: Cleanup behavior

Link Blinks must use the existing cleanup process:

- Expire normally.
- Delete Supabase media.
- Retry failed deletion.
- Preserve Durable Object alarms.
- Keep cleanup idempotent.

No separate cleanup system should be introduced.

## Testing plan

### Shared contracts

- Accept a valid friend-delivery request.
- Accept a valid link-delivery request.
- Reject a friend request without a recipient.
- Reject a link request with a recipient.
- Reject an invalid delivery mode.

### Authorization

- Reject non-friend friend-mode creation.
- Allow an authenticated sender to create a link Blink.
- Reject an invalid share token.
- Reject a share token used for another Blink.
- Reject an expired link.
- Apply claim-attempt limits.

### Lifecycle

- Move a link Blink through `CLAIMED` and `OPENED`.
- Expire a link Blink correctly.
- Retry link media cleanup after storage failure.
- Keep repeated link requests idempotent.

### Frontend

- Render friend selection in friend mode.
- Render share controls in link mode.
- Use edited media for link creation.
- Load the anonymous viewer without Firebase Authentication.
- Display the correct state for an expired link.
- Verify copy and native-share actions.

## Expected files

Likely files to modify:

- `packages/shared/src/contracts.ts`
- `packages/shared/tests/contracts.test.ts`
- `apps/api/src/index.ts`
- `apps/api/src/blink-object.ts`
- `apps/api/src/blink-machine.ts` or the shared lifecycle module
- `apps/api/src/firestore/mirror.ts`
- `apps/api/src/firestore/rest-store.ts`
- `apps/web/src/features/auth/apiClient.ts`
- `apps/web/src/features/send/BlinkComposer.tsx`
- `apps/web/src/features/viewer/BlinkViewer.tsx`
- `apps/web/src/app/App.tsx`
- `apps/web/src/styles/app.css`

Likely new files:

- Anonymous link viewer component.
- Link viewer API helpers.
- Link-delivery tests.

## Definition of done

- Users can choose friend delivery or link delivery.
- Friend Blinks remain restricted to mutual friends.
- Link Blinks open without an account.
- Link tokens are random, hashed, short-lived, and never logged.
- Both modes use the same Durable Object lifecycle.
- Media remains private in Supabase.
- Existing inbox and friend behavior remains intact.
- Expiration and cleanup behavior is preserved.
- Type checking, linting, tests, and production build pass.

## Implementation notes

The friend and link delivery paths are now implemented in the repository. Link Blinks use the existing Durable Object transition machine and private Supabase media storage, but are intentionally not mirrored to Firestore. The share token is generated by the Worker, only its SHA-256 hash is stored in the Durable Object, and link requests require both the share token and the short-lived image token after claim.

Current policy and deployment bindings:

- `BLINK_PUBLIC_APP_URL` is a non-secret Worker variable. `apps/api/wrangler.jsonc` currently points it at `https://blink-web01.vercel.app`.
- `BLINK_LINK_RATE_LIMITER` is a separate Cloudflare rate-limit binding configured for 20 requests per minute per client IP. Link routes fail closed if this binding is absent.
- Unopened links expire after seven days. Once opened, the sender-selected 1–10 second duration remains authoritative.
- Link creation cannot replay the original URL after a successful creation whose response was lost: the raw token is deliberately not persisted. The API returns `LINK_ALREADY_CREATED`; the composer rotates its idempotency key so the sender can create a fresh link. Exact replay of the original URL would require relaxing the hash-only storage requirement (for example, encrypted token storage) or changing the token-generation design.

The implementation has not been deployed. Wrangler configuration and Cloudflare bindings must be deployed before the link flow works on the live Worker.
