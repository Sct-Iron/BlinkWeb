# BlinkWeb

BlinkWeb is a browser-first ephemeral photo-sharing application. The repository is organized as a small workspace so the browser, API, and shared contracts can evolve independently.

## Workspace structure

- `apps/web` - React and Vite browser application
- `apps/api` - Cloudflare Worker and Durable Object application boundary
- `packages/shared` - Shared schemas, types, and the pure Blink state machine

## Current status

The workspace currently contains only the clean application scaffold. Firebase, Firestore, Cloudflare, camera access, and the Blink lifecycle are intentionally not implemented yet. They will be added behind tested contracts, beginning with the server-authoritative Blink state machine.

## Commands

```text
npm run dev
npm run build
npm run lint
npm run typecheck
```

The first implementation milestone is a fixed-image Blink that can be claimed, decoded, acknowledged, refreshed without replay, expired, and purged from R2.
