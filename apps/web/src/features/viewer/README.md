# Viewer

`BlinkViewer` claims a Blink, requests the image through the authenticated Worker,
acknowledges it to start the server-controlled viewing window, shows a countdown,
and closes the Blink when the user is finished. The image is held in a browser blob
URL and revoked when the viewer unmounts.
