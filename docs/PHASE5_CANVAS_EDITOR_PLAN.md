# BlinkWeb Phase 5 Canvas Editor Implementation Plan

## Purpose

Phase 5 adds a small Snapchat-style image editor to the existing BlinkWeb photo flow.

The user should be able to take a photo or choose an image, edit it immediately, and then either send the edited result or discard it. The editor must remain local until the user chooses to send. The existing authenticated upload, server validation, idempotency, inbox, and viewer behavior remain the authority after editing.

The editor is intentionally limited to the smallest useful feature set:

- Caption text.
- Three brush colors.
- Pointer-based drawing.
- Undo.
- One flattened output image.
- Downscaling to a maximum 1080px side.
- WebP export with JPEG fallback.
- Blob-based output with complete resource cleanup.

The following are explicitly deferred: text dragging, eraser, redo, stickers, filters, cropping, rotation, video editing, and advanced typography.

## Current repository context

The current browser flow already supports:

- File selection.
- Camera capture.
- Front/rear camera switching where supported.
- Image validation.
- Preview and discard.
- Authenticated Blink creation.
- Client-side idempotency keys.

The camera currently returns a JPEG `File`, and `createBlink()` currently accepts a `File`. Phase 5 should preserve those boundaries where practical rather than refactoring the working camera flow unnecessarily.

The editor will be introduced between image selection and Blink creation:

```text
camera or file input
        -> editor session
        -> flattened Blob
        -> File adapter
        -> existing authenticated createBlink flow
```

## User experience

### Primary flow

```text
Choose file or capture photo
        -> editor opens automatically
        -> user edits locally
        -> Done
        -> final image preview
        -> Send or Discard
```

### Capture behavior

- Camera capture stops all camera tracks immediately after the frame is captured.
- The camera indicator should turn off before the editor is displayed.
- The captured image is passed to the editor as a `File` or `Blob`.
- No upload occurs when the camera shutter is pressed.

### File behavior

- The file picker accepts JPEG, PNG, and WebP.
- The selected file is validated before opening the editor.
- The file input value is reset after handling so the same file can be selected again.
- No upload occurs when a file is selected.

### Editor actions

- `Undo` removes the most recently completed brush stroke.
- `Done` flattens the scene and returns the final result to the composer.
- `Discard` abandons the entire current image and all edits.
- `Cancel` from the editor behaves like discard and returns to the empty composer.
- A failed export keeps the editor open and displays a retryable error.

### Send behavior

- The final edited image replaces the source image in the composer.
- The existing recipient and duration controls remain available.
- The existing authenticated `createBlink()` function is reused.
- The final `Blob` is converted to a `File` with the correct MIME type and extension.
- The composition’s idempotency key remains stable across retries.
- The key is cleared only after a successful send or a full discard.

## Decisions

### State management

Use local React state with `useReducer` for the editor session. Do not add Zustand or TanStack Query for this phase.

The editor owns temporary state:

- Decode status.
- Base bitmap.
- Caption.
- Committed strokes.
- Selected brush color.
- Export status.
- Editor errors.

The editor must not own authentication, recipient state, server state, or the application-wide inbox.

### Input size

Keep the current 10 MB application image limit. The editor may define an internal larger defensive limit only if a future caller bypasses the normal picker, but normal user input must remain consistent with Phase 4 and the Worker’s 10 MB server limit.

### Output size

Use 300 KB as a preferred target, not a hard failure. If quality steps cannot reach the target, return the smallest valid result with `overBudget: true`. The send flow may decide later whether to accept or reject that result.

### Orientation

Preserve true image orientation in the saved output. If a front-camera preview is mirrored in the future, that mirroring should remain a preview concern unless the product explicitly chooses mirrored final selfies.

### Caption placement

Use a fixed bottom caption band. Text positioning and dragging are deferred.

### Camera source

Initially reuse the existing camera-produced `File`. A future optimization may pass an `ImageBitmap` directly, but that refactor is not required for Phase 5 correctness.

## Editor architecture

Create the following feature structure:

```text
apps/web/src/features/editor/
  config.ts
  errors.ts
  types.ts
  lib/
    validate.ts
    geometry.ts
    decode.ts
    render.ts
    encode.ts
    exportImage.ts
  hooks/
    useEditorSession.ts
    useObjectUrl.ts
    useDrawing.ts
  components/
    CanvasEditor.tsx
    Toolbar.tsx
    CaptionInput.tsx
```

Pure modules must not import React. Browser-only modules may use canvas, `ImageBitmap`, `Blob`, or DOM APIs.

## Configuration

Create `config.ts` with:

```ts
export const MAX_SIDE = 1080
export const TARGET_BYTES = 300_000
export const QUALITY_STEPS = [0.82, 0.72, 0.62] as const
export const MAX_INPUT_BYTES = 10 * 1024 * 1024
export const MAX_INPUT_PIXELS = 50_000_000
export const CAPTION_MAX_CHARS = 100
export const BRUSH_WIDTH = 0.012
export const BRUSH_COLORS = ['#ffffff', '#ff3b5c', '#ffd60a'] as const
```

The editor’s allowed types must match the existing client and Worker validation:

```ts
export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
```

## Contracts

Define the editor contracts in `types.ts`:

```ts
export type EditorSource = Blob | ImageBitmap

export interface NormalizedPoint {
  x: number
  y: number
}

export interface Stroke {
  color: string
  width: number
  points: NormalizedPoint[]
}

export interface Scene {
  base: ImageBitmap
  strokes: Stroke[]
  caption: string
}

export interface EditorResult {
  blob: Blob
  width: number
  height: number
  type: 'image/webp' | 'image/jpeg'
  overBudget: boolean
}
```

Editor errors should use stable codes:

```text
EMPTY_INPUT
UNSUPPORTED_TYPE
TOO_LARGE
DECODE_FAILED
CANVAS_UNAVAILABLE
ENCODE_FAILED
```

## Implementation sequences

### Sequence 1: Foundations and pure validation

Implement:

- Configuration constants.
- Editor error type and codes.
- Source and scene types.
- MIME, empty-file, and byte-limit validation.
- `fitWithin()` geometry helper.
- Normalized point helpers.

`fitWithin()` must never upscale an image and must preserve aspect ratio.

Test:

- Empty input.
- Unsupported MIME type.
- Input above 10 MB.
- Landscape image.
- Portrait image.
- Square image.
- Small image remains unchanged.
- One-pixel image remains valid.

### Sequence 2: Decode and normalize the base image

For a `Blob` or `File`:

1. Validate the MIME type and byte size.
2. Decode with `createImageBitmap` using `imageOrientation: 'from-image'` where supported.
3. Check decoded pixel count against `MAX_INPUT_PIXELS`.
4. Calculate dimensions with `fitWithin()`.
5. Draw onto a normalized canvas at the target dimensions.
6. Create the bounded base `ImageBitmap`.
7. Close the original bitmap immediately.

For an incoming `ImageBitmap`:

- Validate width and height.
- Downscale if necessary.
- Transfer ownership to the editor session.

All decode failures must become `DECODE_FAILED`. The original bitmap must be closed on success, failure, cancellation, and stale source replacement.

### Sequence 3: Single scene renderer

Implement `renderScene(ctx, scene, width, height)` as the only drawing implementation.

Rendering order:

1. Fill with opaque black so JPEG output has no transparent background.
2. Draw the normalized base image.
3. Draw committed brush strokes.
4. Draw the caption band and caption text.

The preview canvas may use display dimensions multiplied by device pixel ratio, but the export canvas must use the normalized base dimensions and must not use device pixel ratio as the export size.

### Sequence 4: Caption rendering

Implement a fixed bottom caption band:

- Empty captions draw nothing.
- Caption text is limited to 100 characters.
- Text is centered horizontally.
- Text wraps using `measureText`.
- Maximum three lines.
- Overflow is truncated with an ellipsis.
- The background is semi-transparent and readable over varied images.

`CaptionInput` must be labelled and expose the character limit to assistive technology.

### Sequence 5: Pointer drawing

The editor canvas must use `touch-action: none`.

Pointer behavior:

1. On `pointerdown`, capture the pointer and begin a stroke.
2. Store the active pointer ID.
3. Convert coordinates through `getBoundingClientRect()` into normalized 0–1 points.
4. Ignore moves from other pointers.
5. Render the in-progress stroke imperatively through `requestAnimationFrame`.
6. Commit the stroke to reducer state on `pointerup`.
7. Cancel and release cleanly on `pointercancel` or lost capture.

Use rounded line caps and joins. A tap with one point should render as a dot. Strokes with no points must be ignored.

React state should update on completed strokes, not on every pointer movement.

### Sequence 6: Undo

Implement undo as a reducer action that removes the last committed stroke.

- Undo is disabled when no strokes exist.
- Undo does nothing while a stroke is in progress.
- Undo triggers a scene redraw.
- No full-canvas `getImageData` snapshots are stored.

### Sequence 7: Encoding

Implement a `toBlob` promise wrapper and an encoder:

1. Attempt WebP at each configured quality.
2. Verify that the returned MIME is actually `image/webp`.
3. If WebP silently returns another type, retry as JPEG.
4. Verify JPEG output is actually `image/jpeg`.
5. Return the first result under `TARGET_BYTES`.
6. If none reaches the target, return the smallest valid result with `overBudget: true`.
7. Return `ENCODE_FAILED` if encoding returns null or an unexpected MIME type.

No base64 output is permitted.

### Sequence 8: Export orchestration

Implement `exportImage(scene)`:

1. Create an offscreen canvas at the base dimensions.
2. Require a 2D context.
3. Render the complete scene.
4. Encode the canvas.
5. Return `EditorResult`.
6. Release temporary canvas-related resources.

The output must be one flattened image. Captions and strokes must no longer exist as separate layers after export.

### Sequence 9: Editor session lifecycle

Implement `useEditorSession(source)` with states:

```text
loading -> ready -> exporting -> ready
                         └----> error
```

Responsibilities:

- Decode the source.
- Own the base bitmap.
- Reset caption and strokes when the source changes.
- Close the base bitmap on source replacement and unmount.
- Guard against stale asynchronous decode results.
- Prevent duplicate exports.
- Preserve the last valid editor state after a recoverable export failure.

If a source changes during decoding, discard and close the stale result.

### Sequence 10: Object URL lifecycle

Create `useObjectUrl(value)` for exported previews.

Ownership rule:

> The code that creates an object URL owns revoking it.

The hook must revoke URLs when:

- The blob changes.
- The component unmounts.
- The image is discarded.
- The final send completes.

Do not call `createObjectURL` from multiple unrelated components.

### Sequence 11: Editor UI

Implement `CanvasEditor` with:

- Loading state.
- Canvas preview.
- Caption input.
- Three-color brush selector.
- Undo button.
- Done button.
- Discard button.
- Error state with retry or choose-another action.

Accessibility requirements:

- Label the caption input.
- Use a labelled radio group for brush colors.
- Mark the active brush with more than color alone.
- Provide accessible button names.
- Disable toolbar actions while exporting.
- Announce important errors with an appropriate live region.

### Sequence 12: Composer integration

Update `BlinkComposer` so both source paths converge on the editor:

```text
file change -> validate -> open editor
camera capture -> validate -> close camera -> open editor
```

The composer should hold:

- The original source only while editing.
- The final edited `File` after `Done`.
- The final preview URL.
- Recipient and duration fields.
- The stable idempotency key for the current composition.

On `Done`:

1. Receive `EditorResult`.
2. Convert the Blob to a correctly named `File`.
3. Replace the source image.
4. Create a preview URL owned by the composer.
5. Close the editor.

On `Discard`:

1. Close the editor.
2. Clear the source and final image.
3. Clear the preview URL.
4. Clear the idempotency key.
5. Return to the empty composer.

On successful send:

1. Clear the final image and preview URL.
2. Clear the idempotency key.
3. Reset the form.

On failed send, preserve the final image and idempotency key so retry remains safe.

## Testing strategy

### Pure unit tests

- MIME validation.
- Empty input.
- Input byte limit.
- Geometry and aspect preservation.
- No-upscale behavior.
- Caption line calculation.
- Stroke normalization.
- Error mapping.

### Browser canvas tests

Use Vitest browser mode or Playwright for APIs unavailable in Node:

- Decode a large portrait image to a maximum 1080px side.
- Preserve aspect ratio.
- Respect EXIF orientation.
- Render captions.
- Render empty captions without a band.
- Render one-point and multi-point strokes.
- Ignore a second pointer.
- Handle pointer cancellation.
- Verify undo.
- Verify output dimensions.
- Verify WebP output.
- Verify JPEG fallback.
- Verify null encoding failure.
- Verify over-budget output.
- Verify repeated edit/export cycles.

### Resource lifecycle tests

- Every created object URL is revoked.
- Every owned bitmap is closed.
- Stale decode results are closed.
- Source replacement resets the scene.
- Unmount releases resources.
- Discard releases resources.

### Integration tests

- File selection opens the editor.
- Camera capture opens the editor.
- Camera tracks stop before editing begins.
- Done returns a flattened image to the composer.
- Discard returns to an empty composer.
- Failed sends preserve the idempotency key.
- Successful sends clear the composition.
- Existing authenticated send, inbox, viewer, and expiry tests remain passing.

## Definition of done

Phase 5 is complete when:

- File and camera inputs open the editor automatically.
- Editing occurs locally before upload.
- Caption, three brush colors, pointer drawing, and undo work.
- Done produces one flattened Blob.
- The output’s longest side is no larger than 1080px and is never upscaled.
- WebP is preferred and JPEG is used when WebP is unavailable.
- MIME types are verified rather than assumed.
- Typical output targets approximately 300 KB, with over-budget results reported.
- The editor does not produce base64 data.
- All owned bitmaps and object URLs are released.
- Discard removes the entire image and returns to the empty composer.
- Failed sends can be retried safely with the same idempotency key.
- Existing server-side validation remains authoritative.
- Automated tests, typecheck, lint, and build pass.
- Manual browser testing confirms the editor works with both camera and file input.

## Deferred work

- Text positioning and dragging.
- Eraser and redo.
- Stickers and filters.
- Crop and rotate controls.
- Video editing.
- Advanced font selection.
- Multi-layer editing.
- Persistent drafts.
- Server-side image content inspection.
