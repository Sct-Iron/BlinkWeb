# BlinkWeb Codebase Manual

This manual explains the current BlinkWeb codebase, how the pieces fit together, and how to work on the project safely.

It describes the repository as it exists today. Phase 0 established authentication and shared contracts. The first Phase 1 Blink lifecycle slice now includes a pure state machine, a Durable Object, private Supabase Storage access, and lifecycle API routes. Stories are not implemented yet.

## 1. What BlinkWeb is

BlinkWeb is planned as a browser-first ephemeral photo-sharing application.

The important architectural idea is that the browser is responsible for the user interface and Firebase sign-in, while the Cloudflare Worker is responsible for trusted server-side decisions. Shared TypeScript/Zod contracts describe data crossing boundaries.

```text
Browser (React + Vite)
        |
        | Firebase ID token in Authorization: Bearer ...
        v
Cloudflare Worker (native Fetch API)
        |
        | verifies token with Firebase's public certificates
        v
Authenticated API code
        |
        v
Shared contracts (Zod schemas + inferred TypeScript types)
```

The current implemented request is:

```text
User signs in with Google
        -> Firebase returns a User and ID token
        -> browser calls GET /health with the token
        -> Worker verifies the token
        -> Worker returns { ok: true, userId }
```

## 2. Repository structure

```text
BlinkWeb/
├── apps/
│   ├── api/                         Cloudflare Worker
│   │   ├── src/
│   │   │   ├── auth.ts              Firebase token verification
│   │   │   └── index.ts             Worker entry point and routes
│   │   ├── tests/                   API unit/integration-style tests
│   │   ├── .dev.vars.example        Local Worker variables
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── web/                         React/Vite browser application
│       ├── src/
│       │   ├── app/                 Application shell and root component
│       │   ├── components/ui/       Future reusable UI components
│       │   ├── features/auth/       Firebase auth and API verification
│       │   ├── features/camera/     Reserved for camera capture
│       │   ├── features/editor/     Reserved for image editing
│       │   ├── features/inbox/      Reserved for conversations/Blinks
│       │   ├── features/stories/    Reserved for stories
│       │   ├── features/viewer/     Reserved for ephemeral viewing
│       │   ├── lib/                 Reserved for browser utilities
│       │   ├── main.tsx             Browser entry point
│       │   └── styles/global.css    Global styling
│       ├── .env.example             Browser configuration template
│       ├── package.json
│       └── tsconfig.json
├── packages/
│   └── shared/
│       ├── src/contracts.ts         Shared Zod schemas
│       ├── src/index.ts             Shared public exports
│       ├── tests/contracts.test.ts  Contract tests
│       ├── package.json
│       └── tsconfig.json
├── docs/                            Project documentation
├── .github/workflows/ci.yml         Continuous integration checks
├── firebase.json                     Firebase emulator configuration
├── firestore.rules                   Firestore security rules
├── wrangler.jsonc                    Cloudflare Worker configuration
├── package.json                      Workspace scripts and dependencies
├── tsconfig.json                     TypeScript project references
└── README.md                         Short setup and project overview
```

The small `README.md` files inside future feature folders are placeholders. They document intended ownership areas but do not represent implemented features.

## 3. Workspace and package responsibilities

The root `package.json` defines an npm workspace:

```json
"workspaces": ["apps/*", "packages/*"]
```

This means one `npm install` installs dependencies for the web app, API, and shared package together. It also allows workspace packages to depend on one another using package names such as `@blinkweb/shared`.

### `apps/web`

The web package contains browser-only code. It uses React, Vite, and Firebase's browser SDK.

It may contain public Firebase configuration such as an API key and project ID. These values identify a Firebase project; they are not substitutes for authorization. The Worker must still verify every ID token before trusting a user.

### `apps/api`

The API package is a Cloudflare Worker. It currently uses the platform's native Fetch handler rather than Hono:

```ts
export default { fetch: handleRequest }
```

That is intentional for Phase 0. The route surface is small, and keeping the first authentication boundary close to the platform makes the security behavior easier to inspect.

### `packages/shared`

The shared package is the boundary between the web app, API, tests, and future services. It contains schemas and types that describe accepted data.

It should not contain browser-specific code, Worker-specific code, Firebase calls, or database access.

## 4. Browser startup flow

### `apps/web/src/main.tsx`

This is the browser entry point.

1. It imports global CSS.
2. It finds the `#root` element from `index.html`.
3. It throws immediately if that element is missing.
4. It renders `<App />` inside React `StrictMode`.

`StrictMode` helps identify unsafe React patterns during development. It may intentionally cause some development-only lifecycle behavior to run more than once; this is not a production duplicate request guarantee.

### `apps/web/src/app/App.tsx`

`App` composes the initial page:

- `AppShell` supplies the site frame and header.
- The main content introduces BlinkWeb.
- `AuthPanel` supplies the current authentication flow.

The app currently proves the authentication boundary rather than rendering the photo-sharing product.

### `apps/web/src/app/AppShell.tsx`

`AppShell` accepts a `ReactNode` called `children` and wraps it in the common page layout. `ReactNode` is used because the shell should accept any valid React content, not only one specific component type.

## 5. Browser authentication

### `apps/web/src/features/auth/authClient.ts`

This module creates and returns the Firebase browser `Auth` instance.

The `config` object reads `VITE_*` variables through Vite's `import.meta.env`. Vite exposes variables with the `VITE_` prefix to browser code. Never put private server credentials in these variables.

Important functions:

#### `isFirebaseConfigured()`

Checks whether all required browser configuration values are present. The UI uses this to display setup guidance instead of attempting Firebase calls with incomplete configuration.

#### `getFirebaseAuth()`

Returns the Firebase `Auth` instance or `null` when configuration is incomplete.

The function uses:

- `getApps()[0]` to reuse an already initialized Firebase app.
- `initializeApp(config)` to initialize the app once.
- `getAuth(app)` to obtain the authentication service.

When `VITE_USE_AUTH_EMULATOR=true`, it connects the Firebase Auth client to the local emulator once. The `emulatorConnected` flag prevents repeated emulator connection calls. Firestore uses the separate `VITE_USE_FIRESTORE_EMULATOR=true` switch and `VITE_FIREBASE_FIRESTORE_EMULATOR_URL` endpoint. The browser only connects Firestore to the emulator when that explicit switch is enabled.

The emulator is useful for browser-side development. The current Worker verifier intentionally does not accept the emulator's unsigned ID tokens.

### `apps/web/src/features/auth/AuthPanel.tsx`

`AuthPanel` owns the visible sign-in state.

State:

- `user`: the current Firebase user, or `null` when signed out.
- `email` and `password`: controlled values for the secondary email form.
- `message`: user-facing success or failure text.
- `isBusy`: prevents duplicate sign-in submissions while an operation is running.

The `useEffect` subscribes to Firebase's `onAuthStateChanged`. Firebase persists and restores the browser session, so the UI should derive signed-in state from this listener rather than assuming a sign-in call is the only way state changes.

### Google sign-in

`handleGoogleSignIn` does the following:

1. Gets the configured Firebase `Auth` instance.
2. Sets the busy state.
3. Creates a `GoogleAuthProvider`.
4. Calls `signInWithPopup`.
5. Sends the resulting Firebase user through `verifySignedInUser`.
6. Clears the busy state in `finally`.

Google is the primary visible sign-in method. Email/password remains available as a secondary method.

The Google provider must be enabled in the Firebase Console. The application domain must also be an authorized Firebase domain when running outside the local development setup.

### `verifySignedInUser`

Firebase authentication proves identity to Firebase. It does not automatically prove identity to the BlinkWeb Worker.

`verifySignedInUser` calls `getHealth`, which obtains a Firebase ID token and sends it to the Worker. The success message is shown only after the Worker accepts the token and returns the caller's UID.

This gives us an end-to-end check rather than only a browser-side Firebase check.

## 6. Browser-to-API communication

### `apps/web/src/features/auth/apiClient.ts`

`getHealth(user)` is the current API client function.

It:

1. Calls `user.getIdToken()`.
2. Sends `GET /health` to `VITE_API_BASE_URL`.
3. Adds `Authorization: Bearer <token>`.
4. Rejects non-2xx responses.
5. Validates the JSON response with `healthResponseSchema`.

The response is parsed rather than blindly trusted. Even though the Worker is our own code, validation protects the browser from unexpected response shapes and keeps the client contract explicit.

## 7. Cloudflare Worker entry point

### `apps/api/src/index.ts`

The Worker exposes:

```text
GET /health                    authenticated health/identity check
POST /blinks                   upload and create a Blink
POST /blinks/:id/claim         claim or retry a Blink
POST /blinks/:id/ack           acknowledge image load and start viewing time
POST /blinks/:id/close         close an opened Blink
GET /blinks/:id/image          authorize and stream the image from Supabase Storage
OPTIONS *                     CORS preflight
everything else               typed 404
```

### Upload format validation

`POST /blinks` validates the uploaded bytes on the Worker with `file-type/core`.
The browser filename and browser-provided MIME type are not trusted. The current
server allowlist is JPEG, PNG, and WebP; video formats remain unsupported until
the shared contracts and viewer support video.

The validator checks file size and binary signatures before uploading to the
private Supabase bucket. Signature detection is not complete media-integrity
validation, malware scanning, or a guarantee that a file is safe to decode.
Those concerns require separate controls if the product later needs them.

### Environment type

```ts
export interface Env {
  FIREBASE_PROJECT_ID: string
  CORS_ORIGINS: string
}
```

Cloudflare injects these values into the Worker. They are not browser environment variables.

`FIREBASE_PROJECT_ID` identifies which Firebase project is trusted. `CORS_ORIGINS` is a comma-separated list of allowed browser origins.

### CORS flow

`parseAllowedOrigins`:

- Splits the configuration on commas.
- Trims whitespace.
- Rejects an empty configuration.
- Accepts only `http` and `https` origins.
- Rejects paths, query strings, and fragments.
- Normalizes origins through `URL.origin`.

`getRequestOrigin` then checks the request's `Origin` header against that allowlist. An origin is echoed only when it is allowed. The Worker does not use `*`.

`withCors` adds:

- `Vary: Origin`, so caches do not reuse one origin's response for another.
- `Access-Control-Allow-Origin` only for an allowed origin.
- Allowed request headers.
- Allowed methods.
- `Access-Control-Max-Age` for preflight responses.

CORS is a browser access-control mechanism, not authentication. A non-browser client can call the Worker directly, so every protected route must still authenticate independently.

### Response helpers

`jsonResponse` serializes a value as JSON, sets the content type, and applies CORS headers.

The route uses `apiErrorSchema.parse(...)` and `healthResponseSchema.parse(...)` before responding. This makes response construction fail loudly if code produces a value that does not satisfy the shared contract.

### Authentication boundary

`authenticate`:

1. Reads the `Authorization` header.
2. Uses `parseBearerToken` to extract the token.
3. Returns a typed `401` when the header is missing.
4. Calls `verifyFirebaseIdToken` for a token.
5. Logs only the failure reason server-side when verification fails.
6. Returns a generic `401` message to the client.

The client never receives certificate errors, signature details, issuer details, or other verification internals.

### Top-level error boundary

`handleRequest` wraps route dispatch in `try/catch`.

Unexpected errors are logged server-side and converted to:

```json
{
  "code": "INTERNAL",
  "message": "An unexpected server error occurred."
}
```

This prevents a thrown error from becoming a response without CORS headers and gives browser clients a consistent error shape.

### The `/health` route

The route is intentionally authenticated in Phase 0. It is currently both:

- a minimal API health check, and
- an identity-boundary check proving that the Worker knows the caller's Firebase UID.

Its successful response is:

```json
{
  "ok": true,
  "userId": "firebase-user-id"
}
```

If a public infrastructure health endpoint is needed later, it should be introduced as a separate contract rather than silently changing this route's meaning.

## 8. Firebase ID-token verification

### `apps/api/src/auth.ts`

This module is the security-critical authentication code.

### `parseBearerToken`

This function accepts an HTTP Authorization header and returns only the token from the exact shape:

```text
Bearer <non-whitespace-token>
```

The match is case-insensitive for `Bearer`, and surrounding whitespace is trimmed. Missing, `Basic`, empty, and malformed values return `null`.

This function does not verify a token. It only extracts one.

### `decodeProtectedHeader`

JWT headers use base64url encoding. `decodeProtectedHeader` safely decodes the protected header and avoids manually using `atob` or parsing an arbitrary token segment.

The decoded header is used only to locate the certificate and check the expected algorithm. It is not trusted as proof of identity. The signature verification remains the authority.

### Certificate retrieval and caching

Firebase publishes a certificate map at Google's certificate URL. Each certificate is associated with a key ID (`kid`).

The module stores:

```ts
interface CertificateCache {
  certificates: Record<string, string>
  expiresAt: number
}
```

`fetchFirebaseCertificates` fetches the map and reads the response's `Cache-Control: max-age` value. If no usable max age is provided, it uses a one-hour fallback.

`getFirebaseCertificates`:

- Reuses an unexpired cache.
- Shares an in-progress fetch between concurrent requests.
- Stores a successful response.
- Can force a refresh.

When a token contains an unknown `kid`, verification refreshes the certificate map once. This supports Firebase key rotation without trusting an unknown key.

The cache is in Worker module memory. Cloudflare Worker isolates may start and stop, so the cache is an optimization rather than durable storage. A new isolate may fetch certificates again.

### Signature and claim verification

`verifyFirebaseIdToken` requires:

- `alg` equal to `RS256`.
- A `kid` header.
- A Firebase certificate matching that `kid`.
- A valid signature.
- The configured Firebase project as the audience.
- The Firebase secure-token issuer for that project.
- A valid expiration through `jwtVerify`.
- A non-empty `sub` claim.
- An `auth_time` that is not in the future.
- An `iat` that is not in the future.

The return value is deliberately small:

```ts
export interface AuthenticatedUser {
  uid: string
}
```

The rest of the JWT payload is not passed around as trusted application state. Future claims should be added deliberately when a feature actually needs them.

## 9. Shared contracts

### `packages/shared/src/contracts.ts`

Zod schemas validate runtime data. TypeScript types provide compile-time help.

For example:

```ts
export const blinkSchema = z.object({
  id: z.string().min(1),
  durationSeconds: z.number().int().min(1).max(10),
  status: blinkStatusSchema,
})

export type Blink = z.infer<typeof blinkSchema>
```

The schema is the runtime rule. The inferred type is the TypeScript representation of that rule.

Current contracts:

- `Blink` and `blinkStatusSchema`
- `BlinkRecord`, `BlinkEvent`, and transition error codes
- Blink creation, close, and image-access request/response contracts
- `Story`
- `Conversation` and `conversationStatusSchema`
- `ApiError`
- `ClaimResponse`
- `AckResponse`
- `HealthResponse`

Some contracts describe future features. Their existence does not mean the corresponding route or state machine exists yet.

### Why contracts are in a separate package

The browser and Worker need to agree on data shapes, but neither should import the other's implementation. Shared contracts provide one source of truth without coupling the runtime layers.

## 10. Firestore and emulators

### `firebase.json`

The Firebase configuration enables local emulators for:

- Auth on port `9099`.
- Firestore on port `8080`.
- Emulator UI on port `4000`.

### `firestore.rules`

The current rules deny every read and write:

```text
allow read, write: if false;
```

This is intentional at the foundation stage. It prevents accidental data access before the data model and authorization rules have been designed. Do not loosen these rules just to make an unfinished feature work.

The Durable Object now delivers pending mirror entries through an isolated Firestore REST adapter. Delivery is alarm-driven and retryable. If Firestore credentials are not configured, entries remain pending and the Durable Object lifecycle still works. Durable Object state remains authoritative.

### Emulator limitation

The browser can connect to the Auth emulator when enabled, but the Worker verifier requires production-format, signed Firebase tokens. Emulator ID tokens are unsigned, so they are intentionally rejected by this Worker.

This prevents a local unsigned-token mode from accidentally being deployed as an authentication bypass.

## 11. Configuration

### Browser configuration

Copy:

```text
apps/web/.env.example -> apps/web/.env.local
```

The browser variables include Firebase project configuration and the API base URL. Vite only exposes variables prefixed with `VITE_`.

### Worker configuration

Copy:

```text
apps/api/.dev.vars.example -> apps/api/.dev.vars
```

The local Worker needs:

```text
FIREBASE_PROJECT_ID=...
CORS_ORIGINS=http://localhost:5173
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...
SUPABASE_STORAGE_BUCKET=blink-media
```

Do not commit `.env.local` or `.dev.vars`. They are intended for local configuration.

### Wrangler configuration

`wrangler.jsonc` defines the Worker name, entry point, compatibility date, Durable Object binding, and local/default variables. Production and preview deployments must use the correct deployed `CORS_ORIGINS` value rather than assuming localhost. Supabase Storage configuration is documented in `docs/SUPABASE_STORAGE_SETUP.md`.

## 12. Testing

### Test command

```text
npm test
```

The root test script uses Node's built-in test runner with TypeScript stripping and discovers tests under:

- `packages/**/tests/**/*.test.ts`
- `apps/**/tests/**/*.test.ts`

### API tests

`apps/api/tests/auth.test.ts` checks:

- Case-insensitive Bearer parsing.
- Rejection of missing and malformed authorization headers.
- Malformed JWT rejection before certificate fetching.

`apps/api/tests/routes.test.ts` checks:

- Missing authentication returns typed `401`.
- Invalid tokens return a generic `401` and are logged server-side.
- Unknown routes return typed `404`.
- Allowed CORS origins are echoed.
- Preflight responses contain `Vary` and max-age headers.
- Invalid CORS configuration returns typed `500`.

### Shared contract tests

`packages/shared/tests/contracts.test.ts` checks:

- Valid delivered Blinks.
- Invalid Blink durations.
- Valid stories, conversations, errors, claims, and acknowledgements.
- Invalid conversation member counts.

Tests should verify observable behavior rather than implementation details. For example, the malformed JWT test checks that certificate fetching does not happen; it does not depend on jose's exact error message.

## 13. Verification commands

Run these from the repository root:

```text
npm test
npm run typecheck
npm run lint
npm run build
```

On this Windows setup, PowerShell may block `npm.ps1`. If that happens, use:

```text
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
```

### What each check means

- `npm test`: runtime behavior tests.
- `npm run typecheck`: TypeScript project-reference validation.
- `npm run lint`: style and static correctness checks.
- `npm run build`: web TypeScript compilation and Vite production bundle.

Passing these checks does not prove that Firebase Console settings, Google sign-in, deployed CORS origins, or Cloudflare deployment configuration are correct. Those require a manual smoke test.

## 14. Manual Phase 0 smoke test

1. Enable Google Authentication in the Firebase Console.
2. Confirm the Firebase project ID matches both browser and Worker configuration.
3. Configure `apps/web/.env.local`.
4. Configure `apps/api/.dev.vars`.
5. Start the Worker:

   ```text
   npm run dev:api
   ```

6. Start the web application in another terminal:

   ```text
   npm run dev
   ```

7. Open the Vite URL.
8. Select `Continue with Google`.
9. Complete Google sign-in.
10. Confirm the page reports the UID returned by the Worker.
11. Check the Worker terminal for errors. A successful request should not print token-verification failure messages.

If Google sign-in succeeds in the browser but the page reports an API failure, check:

- `FIREBASE_PROJECT_ID` matches the browser project.
- The Worker can reach Google's certificate endpoint.
- `CORS_ORIGINS` includes the exact Vite origin.
- The browser is not using the Auth emulator while the Worker expects a production token.

## 15. Security rules for future work

When implementing the next phases:

1. Treat browser input as untrusted.
2. Authenticate before loading user-owned data.
3. Authorize every resource against the authenticated UID.
4. Validate request bodies and responses with shared schemas.
5. Keep object keys and temporary access tokens server-controlled.
6. Do not put Firebase service-account credentials, Cloudflare API tokens, or signing secrets in `VITE_*` variables.
7. Keep expiry enforcement on the server, not only in React timers.
8. Never make a test pass by weakening authentication or expiry checks.
9. Do not log Firebase ID tokens, image tokens, private keys, or full request bodies.
10. Add tests for both the allowed path and the unauthorized path whenever a new route is added.

## 16. How to add a new API route

For the current native Fetch structure:

1. Add or update a shared request/response schema.
2. Add a test for success, missing authentication, invalid input, and authorization failure where relevant.
3. Add route matching in `handleRequest`.
4. Call `authenticate` before user-owned work.
5. Validate request data with the schema.
6. Perform the server-side operation.
7. Validate the response with the shared response schema.
8. Return through `jsonResponse` so CORS and content type remain consistent.
9. Run all verification commands.

Do not duplicate token verification logic in individual routes.

## 17. Planned next concepts

The pure Blink state machine, Durable Object shell, and private Supabase Storage access are now implemented. Before extending them with more product behavior, keep these rules explicit:

- Legal Blink statuses.
- Allowed transitions.
- Who can perform each transition.
- Which timestamps are written.
- What happens when a Blink is expired.
- Which errors are deterministic and testable.

Durable Objects own serialized per-Blink state transitions. Supabase Storage stores image bytes, while the API controls authorization and time-limited access. The browser should not decide whether an image is still valid.

## 18. Current completion status

Phase 0 and the Phase 1 lifecycle slice are implemented and automated checks pass. The remaining confirmation is operational:

- Google provider enabled in Firebase.
- Local or deployed CORS origins configured correctly.
- Manual browser sign-in completed.
- Authenticated `GET /health` confirmed end to end.

For the Phase 1 backend slice, also verify:

- The private `blink-media` Supabase bucket exists.
- Wrangler deploys the `BlinkDurableObject` migration.
- A multipart image can be uploaded.
- Claim, acknowledgement, close, and expiry work against the local Worker.
- Pending mirror outbox entries are stored with lifecycle changes.
- Successful mirror delivery marks the matching entry complete.
- Failed mirror delivery increments attempts and schedules exponential backoff.

Until those steps are performed, the codebase is verified structurally and through automated tests, but not fully verified against the live Firebase and Cloudflare environments. The recipient inbox and browser viewer are implemented; reconciliation tooling remains future work.
