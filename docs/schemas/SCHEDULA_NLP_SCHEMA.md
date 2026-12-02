## Quick Add parsing

**Parser pipeline:** [open the Quick Add process diagram](diagrams/quick-add-process.html).

![Quick Add parser process](diagrams/quick-add-process.svg)

**Mermaid chart:**

```mermaid
flowchart LR
  input["01 · User text<br/>English · Taglish"] --> intent["02 · Intent<br/>add · cancel · find"]
  intent --> slots["03 · Slot parsing<br/>day · time · place"]
  slots --> title["04 · Structured title<br/>consume · trim"]
  title --> result["05 · Dialog result<br/>add · cancel · suggest"]
  safety["240-character cap · deterministic fallback<br/>No direct database write; confirm before saving"] -.->|safety| result
```

Quick Add runs in the browser through window.QuickAddParser, implemented in
[frontend/scripts/quickAddParser.js](../../frontend/scripts/quickAddParser.js).
Builder and account setup load the parser directly; its NLP runtime is imported
only when a request is parsed. If the pinned ESM imports are unavailable, the
parser continues with its deterministic lexicon and consuming rules.

The parser uses pinned browser ESM imports of wink-nlp 2.4.0 and
wink-eng-lite-web-model 1.8.1. NLP supplies normalized token forms, lemmas,
stems, stop-word flags, and a POS fallback for intent recognition. Deterministic
rules then consume time, duration, weekday/date, modality, room, and instructor
slots before building a title from the remaining content words.

Supported results include:

- Weekly blocks with English or Filipino weekday names, time ranges, and
  optional room/instructor details.
- Meeting requests that prefill Smart Schedule, including whole-hour duration
  and recognized date, week, weekday, and day-part constraints.
- Cancellation requests that identify a weekly block by weekday and title,
  including verbs framed by polite request language.
- Add, cancel, find-time, and unsupported action classification, plus
  meeting/project/event/class/study context detection.

The parser returns structured data; Builder and setup check overlaps and handle
saving. Every parser result includes action, context, and a when object.
Context is parser metadata and is not persisted to the events table. Function
words are trimmed from title edges, while content such as “with Ana” and
“capstone project” stays in the title. Request frames such as “please,” “can you,”
and “paki” are removed before extraction.

The event schema already has a category column, but Quick Add keeps context
parser-only until per-context persistence and default colors are separately
decided. The browser NLP runtime is not a backend runtime dependency. Parser
tests use the real pinned model through a fixed-clock helper in
[backend/test/quickAddParser.test.js](../../backend/test/quickAddParser.test.js).
The shared examples in
[frontend/scripts/quickAddExamples.js](../../frontend/scripts/quickAddExamples.js)
also drive dialog chips, error suggestions, tests, and the generated demo inputs.
