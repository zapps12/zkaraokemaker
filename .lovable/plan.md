# Make video backgrounds clear and reliable

## What will change
- Add a prominent “Video background” upload choice in the Background tab.
- Accept common video formats, including MP4, MOV, WebM, and MKV.
- Validate that the selected file is a video and show a clear error for the wrong file type.
- Show the selected video’s filename and local/cloud save state.
- Keep the background video playing behind lyrics in preview and include it in exported videos.
- Synchronize preview video seeking and restarting with the song playback.

## Technical details
- Preserve the existing private cloud upload and saved-project loading behavior.
- Revoke replaced local file URLs to avoid retaining large video files in memory.
- Verify the video picker and editor render without browser errors.
