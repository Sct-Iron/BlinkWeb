# Phase 4 status: browser camera and upload fallback

## Code implementation

The code-side Phase 4 gate is complete. The camera flow now includes:

- Permission and unsupported-browser handling.
- A bounded startup timeout.
- Distinct handling for a busy or unavailable camera.
- Detection of a usable video frame before entering the `live` state.
- Front/rear camera switching where the device supports it.
- Canvas capture with audio disabled.
- Track and `srcObject` cleanup on stop, replacement, failure, stale requests, capture, and unmount.
- JPEG, PNG, and WebP upload fallback validation.
- Authenticated and client-idempotent reuse of the existing send flow.

## Automated verification

- `npm.cmd test`: 47 passed, 0 failed.
- `npm.cmd run typecheck`: passed.
- `npm.cmd run lint`: passed.
- `npm.cmd run build`: passed.

The automated suite covers image validation, including supported formats and oversized files. Browser camera hardware and MediaStream lifecycle behavior still require real-device testing.

## Manual verification checklist

Record the browser, device, date, and result for each item:

- [ ] Desktop: allow camera, preview a frame, capture, discard, and retake.
- [ ] Desktop: deny permission and use the file fallback.
- [ ] Desktop: switch front/rear camera where available.
- [ ] Desktop: stop the camera and confirm the hardware indicator turns off.
- [ ] Mobile: allow camera, preview a frame, capture, discard, and retake.
- [ ] Mobile: deny permission and use the file fallback.
- [ ] Mobile: switch front/rear camera where available.
- [ ] Mobile: leave the composer and confirm the hardware indicator turns off.
- [ ] Send a captured image through the authenticated sender flow.
- [ ] Confirm the recipient inbox and viewer flow still work.
- [ ] Confirm JPEG, PNG, WebP, oversized, and unsupported files behave as expected.
