## Quick Add parsing

**Parser pipeline:**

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

## How WinkNLP is used

Before NLP runs, the parser normalizes input and translates selected Taglish schedule words into English—for example, `bukas` to `tomorrow` and `hapon` to `afternoon`. Those transformations are parser rules, not WinkNLP behavior ([quickAddParser.js](frontend/scripts/quickAddParser.js#L74), [quickAddParser.js](frontend/scripts/quickAddParser.js#L83)).

In the browser, it lazily imports the local WinkNLP and English model bundles, then enables the `pos` pipe. If loading fails, it uses its own simple token fallback ([quickAddParser.js](frontend/scripts/quickAddParser.js#L70), [quickAddParser.js](frontend/scripts/quickAddParser.js#L154)). The backend test helper constructs the same NLP runtime directly ([quickAddParser.js](backend/test/helpers/quickAddParser.js#L3)).

- **Tokenization:** `readDoc(scheduleText).tokens()` asks WinkNLP to split the normalized schedule text into tokens. The parser reads each token’s original `value` and normalized `normal` form ([quickAddParser.js](frontend/scripts/quickAddParser.js#L108)). For example, WinkNLP returned `The`, `students`, `are`, `studying`, `meetings` as five tokens in my probe. When Wink is unavailable, the parser instead extracts letter/number sequences with a regular expression ([quickAddParser.js](frontend/scripts/quickAddParser.js#L91)).

- **Lemmatization:** The parser reads Wink’s `its.lemma` output and uses it to build semantic text. In the probe, `students → student`, `are → be`, and `studying → study` ([quickAddParser.js](frontend/scripts/quickAddParser.js#L114), [quickAddParser.js](frontend/scripts/quickAddParser.js#L140)). This is the model’s lemma output; the no-Wink fallback simply uses each lowercase token as its own lemma ([quickAddParser.js](frontend/scripts/quickAddParser.js#L94)).

- **Stemming:** It reads `its.stem` separately from the lemma. In the probe, `studying → studi` and `meetings → meet`; these stems can differ from the more word-like lemmas. The parser includes normal, lemma, and stem forms in its lookup set ([quickAddParser.js](frontend/scripts/quickAddParser.js#L115), [quickAddParser.js](frontend/scripts/quickAddParser.js#L141)). Without Wink, the fallback sets stem equal to the unchanged lowercase token ([quickAddParser.js](frontend/scripts/quickAddParser.js#L97)).

- **Stop-word flags:** Wink supplies `its.stopWordFlag`; the parser combines that flag with its own Taglish stop-word list. It explicitly exempts the normalized token `may` from being treated as a stop word, because it can mean the month of May ([quickAddParser.js](frontend/scripts/quickAddParser.js#L116), [quickAddParser.js](frontend/scripts/quickAddParser.js#L133)). Stop words are excluded from `semanticText` and the `has()` lookup forms ([quickAddParser.js](frontend/scripts/quickAddParser.js#L140)). The fallback uses a smaller, hard-coded list rather than Wink’s flags ([quickAddParser.js](frontend/scripts/quickAddParser.js#L98)).

- **POS tagging:** POS is enabled when the runtime is created, then the parser reads `its.pos` for each token. If POS extraction throws, it continues with empty POS values ([quickAddParser.js](frontend/scripts/quickAddParser.js#L118)). It uses POS for a narrow intent fallback: an unknown leading token tagged as a verb can be classified as an unsupported command ([quickAddParser.js](frontend/scripts/quickAddParser.js#L230)). In my probe, `studying` was tagged `VERB`; several Filipino words were tagged `NOUN`, so POS should be understood as a model signal rather than reliable Taglish analysis.

Skipped: broader backend tests and browser execution; this was a focused parser test plus a direct Wink runtime probe. Risk: when the browser ESM bundles cannot load, stems collapse to lowercase tokens and POS tags are unavailable.
