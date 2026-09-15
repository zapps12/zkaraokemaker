# Progressive karaoke highlighting

## What will change
- Remove the literal horizontal line and its toggle/color setting.
- Highlight the active lyric itself from left to right as the song advances.
- Use each lyric line’s timestamp and the next line’s timestamp to calculate the sweep.
- Match the same progressive highlighting in both the live preview and exported video.

## Technical details
- Keep the existing active and inactive lyric colors as the two states of the sweep.
- Clamp progress for untimed, first, and final lines so highlighting remains stable.
- Preserve compatibility with previously saved projects that contain the old line settings.
- Verify the preview visually and check the affected export code.
