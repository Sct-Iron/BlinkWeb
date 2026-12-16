# Custom BlinkWeb authentication emails

BlinkWeb keeps Firebase Authentication as the identity system, but sends verification and password-reset messages through Resend. The browser never receives Firebase Admin credentials or the Resend API key.

## How the flow works

1. The web app creates or signs in a Firebase user.
2. For verification, the browser sends the user's Firebase ID token to `POST /auth/send-verification`.
3. For password reset, the browser sends an email address to `POST /auth/request-password-reset`.
4. The Worker obtains a short-lived Google OAuth access token using the Firebase service-account key.
5. The Worker calls Firebase Identity Toolkit `accounts:sendOobCode` with `returnOobLink: true`.
6. The Worker places that official Firebase action link into the branded Resend template.

The Worker uses the documented Identity Toolkit REST flow instead of importing the Node-oriented Firebase Admin SDK. This keeps private-key signing and action-link generation server-side while remaining compatible with the Cloudflare Workers runtime.

## Firebase setup

1. In Firebase Console, open Project settings → General and copy the Web API key into `FIREBASE_WEB_API_KEY`.
2. Open Project settings → Service accounts and create or download a service-account key.
3. Store its `client_email` as `FIREBASE_SERVICE_ACCOUNT_EMAIL` and its `private_key` as `FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY`.
4. Keep the private key out of Git, Vite variables, browser code, and logs. The existing Firestore service-account variables may be reused, but separate names are clearer.
5. Add the deployed frontend host to Firebase Authentication → Settings → Authorized domains.
6. Ensure the Firebase Authentication email/password provider is enabled.
7. Set `AUTH_ACTION_CONTINUE_URL` to the frontend route that should receive users after the Firebase action is completed, for example `https://blink-web01.vercel.app/auth`.

The continue URL must be an authorized Firebase domain. The Firebase action handler remains responsible for validating expiration, one-time use, and the action code.

## Resend setup

1. Create a Brevo account and API key.
2. Add a sender under **Settings → Senders**, then verify it using the code Brevo sends to that address. Domain authentication is optional for initial testing.
3. Add and verify an individual sender email in Brevo. A custom domain is optional for testing. Set `BREVO_FROM_EMAIL` to that sender, for example `BlinkWeb <your-verified-email@example.com>`.
4. Store the API key only as a Cloudflare Worker secret.

From the repository root, configure production secrets with Wrangler:

```powershell
npx wrangler secret put BLINK_INTERNAL_SECRET --config apps/api/wrangler.jsonc
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_EMAIL --config apps/api/wrangler.jsonc
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY --config apps/api/wrangler.jsonc
npx wrangler secret put BREVO_API_KEY --config apps/api/wrangler.jsonc
npx wrangler secret put BREVO_FROM_EMAIL --config apps/api/wrangler.jsonc
```

Do not paste secrets into `wrangler.jsonc`. For local development, put them in `apps/api/.dev.vars`, which is ignored by Git, using the placeholders in `.dev.vars.example` as a guide.

## Cloudflare configuration

`apps/api/wrangler.jsonc` contains the non-secret values:

- `FIREBASE_PROJECT_ID`
- `FIREBASE_WEB_API_KEY`
- `AUTH_ACTION_CONTINUE_URL`
- `CORS_ORIGINS`
- the `EMAIL_RATE_LIMITER` binding

The rate limiter is intentionally best-effort and approximate by Cloudflare location. It limits verification requests to five per minute per key. Password-reset responses are always generic so the API does not disclose whether an email is registered. Delivery/configuration failures still return a server error so they are observable and retryable.

The configured rate-limit namespace ID must be unique for the Cloudflare account. If `1001` is already used, change it before deployment. The rate-limit binding requires a Wrangler version that supports the `ratelimits` configuration; upgrade the root Wrangler dependency if the current CLI rejects that field.

Deploy after configuring secrets and the binding:

```powershell
npm.cmd run deploy:api
```

## Frontend behavior

- New email/password accounts request a branded verification email immediately after Firebase account creation.
- The verification screen uses the Worker route when the user asks to resend the message.
- Password reset uses the Worker route and does not call Firebase's client email helper directly.
- Google sign-in is unchanged.

If email delivery fails after account creation, the Firebase account still exists. The user can use the verification screen's resend action after the Worker configuration is corrected.

## Testing and limitations

The route tests cover malformed payloads, authenticated verification, enumeration-safe unknown reset addresses, delivery failure handling, and rate limiting. The full repository test suite also covers existing Blink, Story, Firestore, storage, and authentication behavior.

Firebase action links are official Firebase links, but Brevo delivery is external infrastructure and can fail. `file-type`-style binary validation is unrelated to these emails. The templates do not claim that email itself is a secure identity channel; users should still protect their account and ignore unexpected reset messages.
