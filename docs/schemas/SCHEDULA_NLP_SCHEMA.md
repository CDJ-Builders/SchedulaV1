## Quick Add parsing

Quick Add runs in the browser through `window.QuickAddParser`, implemented in
[`frontend/scripts/quickAddParser.js`](../../frontend/scripts/quickAddParser.js).
Builder and account setup load the parser directly; its NLP runtime is imported
only when a request is parsed.

The parser uses pinned browser ESM imports of `wink-nlp` 2.4.0 and
`wink-eng-lite-web-model` 1.8.1. NLP supplies normalized token forms, lemmas,
stems, and stop-word flags for intent recognition. Deterministic parsing rules
then extract schedule data and validate time ranges.

Supported results include:

- Weekly blocks with English or Filipino weekday names, time ranges, and
  optional room/instructor details.
- Meeting requests that prefill Smart Schedule, including whole-hour duration
  and recognized date/day-part constraints.
- Cancellation requests that identify a weekly block by weekday and title.

The parser returns structured data; Builder and setup check overlaps and handle
saving. The NLP runtime is not a backend dependency. Parser tests use an
injected runtime in [`backend/test/quickAddParser.test.js`](../../backend/test/quickAddParser.test.js).
