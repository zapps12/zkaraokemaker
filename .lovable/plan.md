# Improve AI lyric timing

## What will change
- Align smaller overlapping audio sections so the AI can place each lyric line more precisely.
- Keep confirmed lines around each section boundary as context, preventing skipped or duplicated lyrics.
- Stop treating later matched lines as proof that every earlier line was found.
- Preserve unmatched lines until a later audio section can identify them instead of immediately guessing their times.
- Use weighted interpolation only for genuinely unmatched lines after the full song has been analyzed.
- Show the actual AI error when alignment cannot run, rather than hiding it behind an inaccurate automatic estimate.

## Technical details
- Request line-start timestamps with confidence from the audio-capable alignment model.
- Reconcile overlapping results by lyric index and confidence, while enforcing chronological order.
- Use shorter windows and adaptive lyric batches to reduce repeated-chorus and boundary drift.
- Test the AI call and verify the editor still loads without errors.
