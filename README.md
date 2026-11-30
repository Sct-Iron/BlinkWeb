# BlinkWeb

BlinkWeb is a browser-first ephemeral photo-sharing application. The workspace separates the browser app, the Cloudflare Worker, and shared contracts so the security-critical lifecycle can be tested independently.

## Workspace structure

- `apps/web` - React and Vite browser application
- `apps/api` - Cloudflare Worker Fetch handler and authentication boundary
- `packages/shared` - Zod schemas, inferred types, and the future pure Blink state machine

## Phase 0 foundation

The foundation currently includes:

- Strict TypeScript project references
- Shared Zod contracts
- Firebase web authentication client
- Firebase ID-token verification in the Worker using Google certificates
- Authenticated `GET /health` route
- Local Firebase Auth and Firestore emulator configuration
- Locked-down Firestore rules
- Wrangler local Worker configuration
- CI checks for tests, typechecking, linting, and the web build

The Worker uses the native Fetch API at this stage. This keeps the first authentication boundary small and removes framework behavior from the security proof. Route contracts are independent of that choice.

## Phase 1 progress

The first Blink lifecycle slice now includes:

- Pure Blink state transitions in `packages/shared/src/blink-machine.ts`
- One Durable Object per Blink
- Durable Object alarms for unopened, claimed, and opened expiry
- Private Supabase Storage image storage through the Worker
- Opaque, hashed image tokens
- Idempotent Blink creation keys
- `POST /blinks`, claim, acknowledgement, close, and image-access routes
- Durable mirror outbox entries with alarm-driven Firestore synchronization

The Firestore mirror is a queryable read model. Durable Object state remains authoritative for Blink expiry and image access. Real Firestore delivery requires the optional server-side Firestore credentials described in `apps/api/.dev.vars.example`.

## Local setup

1. Install dependencies:

   ```text
   npm install
   ```

2. Create a Firebase project and enable Google Authentication. Email/Password Authentication is also supported as a secondary sign-in method. Copy `apps/web/.env.example` to `apps/web/.env.local` and fill in the web configuration.

3. Copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars` and set `FIREBASE_PROJECT_ID` to the same project ID.

   The API Wrangler configuration lives in `apps/api`, so Wrangler loads this
   file automatically for local development.

4. Start the Worker:

   ```text
   npm run dev:api
   ```

5. Start the web app in another terminal:

   ```text
   npm run dev
   ```

6. Open the displayed Vite URL, sign in with Google, and confirm that the page reports the authenticated user ID from `GET /health`.

For deployment from the repository root, run Wrangler with:

```text
npx wrangler deploy --config apps/api/wrangler.jsonc
```

## Firebase emulators

Start the local Auth and Firestore emulators with:

```text
npm run emulators
```

The emulator UI runs at `http://127.0.0.1:4000`. Set `VITE_USE_AUTH_EMULATOR=true` when testing browser authentication against the emulator.

The Worker intentionally does not accept emulator ID tokens. Firebase documents that emulator ID tokens are unsigned and are accepted by Firebase Admin SDK only when emulator mode is explicitly enabled. The Worker verifier requires production-format, RS256-signed Firebase ID tokens, so there is no local authentication bypass that could accidentally reach production.

## Verification commands

```text
npm test
npm run typecheck
npm run lint
npm run build
```

The next implementation milestone is the pure Blink state machine in `packages/shared`, followed by Durable Object state and Supabase Storage integration.
