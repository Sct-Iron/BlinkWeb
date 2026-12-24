# Inbox

The Inbox shows the signed-in user's friends and cached per-friend Blink histories. Friend profiles come from the existing public-profile query, and the conversation API verifies reciprocal friendship and blocks before returning history. Conversation rows are sorted by their latest activity and searched locally.

On desktop, the Inbox uses a conversation list and active conversation pane. On mobile, the list is the Inbox screen and selecting a friend opens a full-screen conversation; the global mobile header and navigation are hidden until the Chats back button returns to the list.

Sending from a conversation opens the existing `BlinkComposer` with a fixed recipient. It continues through the existing camera or upload, editor, preview, and send API. Received Blinks are opened through `BlinkViewer`, which keeps claim, image authorization, acknowledgement, countdown, and close behavior in the existing backend lifecycle.

Thread entries align like messages and show sender-colored delivery or opened states. A failed direct send is retained in component state with its original image and idempotency key so the recipient can retry it from the thread; retry status changes optimistically and returns to failed if the send request fails.

Private query keys include the authenticated user's UID. Inbox data refreshes every 30 seconds while active and inbox/conversation queries refresh on focus and reconnect. Sending or opening a Blink invalidates the affected cache entries. Inbox and Blink delivery data currently use the authenticated Worker REST API; there is no client-side Firestore real-time listener for those records to preserve.
