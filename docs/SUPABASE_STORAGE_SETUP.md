# Supabase Storage setup

Blink media is stored in a private Supabase Storage bucket. The browser never
contacts Supabase Storage directly. The Cloudflare Worker authenticates the
Firebase user, asks the Durable Object to authorize the Blink, and then proxies
the private object response.

## Create the bucket

1. Create or select the Supabase project.
2. Open the SQL Editor.
3. Run [`supabase/storage.sql`](../supabase/storage.sql).
4. Confirm that `blink-media` is private.
5. Do not add anonymous or authenticated read/write policies to this bucket.

The Worker uses the service-role key, which bypasses Storage RLS. That key must
remain server-side and must never be placed in a `VITE_` variable.

## Worker configuration

Local development uses `apps/api/.dev.vars`:

```text
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-server-only-service-role-key
SUPABASE_STORAGE_BUCKET=blink-media
```

Production configuration should use Cloudflare Worker variables/secrets:

```powershell
npm.cmd exec -- wrangler secret put SUPABASE_URL --config apps/api/wrangler.jsonc
npm.cmd exec -- wrangler secret put SUPABASE_SERVICE_ROLE_KEY --config apps/api/wrangler.jsonc
```

`SUPABASE_STORAGE_BUCKET=blink-media` is a non-secret Worker variable already
declared in `apps/api/wrangler.jsonc`.

Deploy the API with:

```powershell
npm.cmd exec -- wrangler deploy --config apps/api/wrangler.jsonc
```

## Access model

The Worker uses the Supabase Storage object API for upload, download, and
deletion. It does not create signed URLs for Blink viewing because signed URLs
cannot be individually revoked. The Worker streams the object only after the
Durable Object validates the current Blink state and image token.

## Existing media

No automated media migration was run. The previous Cloudflare object bucket was
never confirmed as provisioned, so existing production objects must be checked
manually before any cleanup. Do not delete any old provider data until each
object has been copied, size-checked, and verified in Supabase.
