-- Run this in the Supabase SQL editor.
-- The bucket is private. Only the server-side service-role client used by the
-- Cloudflare Worker can access Blink media.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'blink-media',
  'blink-media',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'blink-avatars',
  'blink-avatars',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Do not add anonymous or authenticated storage.objects policies.
-- The Worker uses the service-role key after Firebase and Blink authorization.
