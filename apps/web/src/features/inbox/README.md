# Inbox

The Inbox shows the signed-in user's friends and cached per-friend Blink histories. Friend profiles come from the existing public-profile query, and the conversation API verifies reciprocal friendship and blocks before returning history. Conversation rows are sorted by their latest activity and searched locally.

On desktop, the Inbox uses a conversation list and active conversation pane. On mobile, the list is the Inbox screen and selecting a friend opens a full-screen conversation; the global mobile header and navigation are hidden until the Chats back button returns to the list.

Sending from a conversation opens the existing `BlinkComposer` with a fixed recipient. It continues through the existing camera or upload, editor, preview, and send API. Received Blinks are opened through `BlinkViewer`, which keeps claim, image authorization, acknowledgement, countdown, and close behavior in the existing backend lifecycle.

Thread entries align like messages and show sender-colored delivery or opened states. A failed direct send is retained in component state with its original image and idempotency key so the recipient can retry it from the thread; retry status changes optimistically and returns to failed if the send request fails.

Private query keys include the authenticated user's UID. Inbox and conversation data are initially loaded through the authenticated Worker API, then kept current by signed-in Firestore listeners for Blink delivery metadata. Listener updates merge by Blink version so a delayed API response cannot replace newer state. Story feed metadata is still loaded through the Worker and invalidated when authorized Firestore Story or Story-view changes arrive; media retrieval and viewing authorization remain Worker-controlled. Friend and request listeners update the shared TanStack Query cache and invalidate relationship data when those records change. Signing out unmounts these listeners with the authenticated application.
