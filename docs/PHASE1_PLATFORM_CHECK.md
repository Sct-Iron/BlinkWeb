# Phase 1 Platform Check

This document records the local toolchain verification performed before adding Durable Object, alarm, and R2 application code.

## Local versions

- Wrangler: `3.114.17`
- `@cloudflare/workers-types`: `4.20250604.0`
- Zod: `4.6.7`

These versions are installed through the repository lockfile. The checks below confirm local type and configuration support; they do not replace a deployed Cloudflare smoke test.

## Verified locally

### Durable Objects

The installed Workers types expose:

- `DurableObject`
- `DurableObjectState`
- `DurableObjectNamespace`
- `DurableObjectStorage`
- `DurableObjectStorage.transaction(...)`
- `DurableObjectStorage.getAlarm()`
- `DurableObjectStorage.setAlarm(...)`
- `DurableObjectStorage.deleteAlarm()`

The installed Wrangler configuration schema supports:

- `durable_objects.bindings`
- Durable Object migrations
- `new_classes`
- `new_sqlite_classes`

This supports the planned one-Durable-Object-per-Blink design, subject to a later local runtime prototype.

### R2

The installed Workers types expose `R2Bucket` operations needed by the first vertical slice:

- `put`
- `get`
- `head`
- `delete`
- `list`

The R2 object type exposes response metadata and a readable body, which is sufficient for controlled Worker-mediated image reads.

The Wrangler schema also supports `r2_buckets` bindings.

### Durable Object alarms

The installed types expose both:

- `DurableObjectState.setAlarm(...)` for scheduling a timestamp.
- `DurableObject.alarm(...)` for receiving an alarm callback.

The Phase 1 implementation should still verify scheduling and retry behavior with a small Worker runtime test before relying on it for expiry guarantees.

## Not yet verified

The following require a runtime or deployment prototype rather than static inspection:

1. Local Wrangler Durable Object binding behavior.
2. Durable Object migration behavior for the selected class name.
3. Alarm timing, late delivery, and duplicate invocation behavior.
4. R2 local development behavior and object body streaming.
5. Production R2 binding configuration.
6. Secure Firestore REST authentication from a Worker.
7. The final Firestore mirror and outbox mechanism.

## Prototype boundary

The first platform prototype should be intentionally smaller than the product implementation:

1. Add one temporary Durable Object class with a counter in storage.
2. Add one alarm that increments the counter.
3. Add one temporary R2 binding and write/read/delete a test object.
4. Exercise both through a local Worker request.
5. Remove or convert the prototype into production code only after the runtime behavior is confirmed.

No production state-machine behavior should depend on platform assumptions that have only been inferred from type definitions.
