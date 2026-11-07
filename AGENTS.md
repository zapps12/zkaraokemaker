# Architecture rules

- Keep heard-word validation in a browser-safe pure helper with regression tests; server alignment must check independent heard text before accepting timestamps to reject unrelated vocalizations.
- Auto-sync sections run through the tested retry helper with a time limit, a screen wake lock and resume-from-first-untimed-line, because locked phones kill long AI requests; a failed section keeps lines already matched.
- Apply confirmed AI lyric times through a pure tested helper without onset snapping or interpolation; unmatched timings remain unchanged and AI errors do not trigger sound-based fallback.