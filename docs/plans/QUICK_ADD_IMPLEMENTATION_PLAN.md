# Quick Add NLP Improvement Plan (All Phases)

**Repository:** CDJ-Builders/SchedulaV1
**Primary file:** `frontend/scripts/quickAddParser.js`
**Status:** Weekly-context detection (tomorrow, weekdays, next week, day parts, Filipino day names, `when` object) is **done and tested**. Everything else below is open.

**Suggested PR order:** PR1 (done) → PR2 (Phases 0–1) → PR3 (Phases 2–3) → PR4 (Phase 4) → PR5 (Phase 5) → PR6 (Phase 6)

---

## Current problems (baseline)

| Input | Current result |
|---|---|
| `please add a meeting on Thursday 8am to 10 am` | block titled "please a meeting" |
| `create a meeting Thursday 8-10am` | block titled "create a meeting" |
| `schedule me a meeting on friday 2pm to 4pm` | block titled "me a meeting" |
| `add a project deadline on Monday 1-3pm` | block titled "a project deadline" |
| `Please remove Tuesday Math 210` | error (delete regex anchored to `^cancel\|delete\|remove`) |
| `can you cancel my friday class` | error, same cause |

**Root causes**

1. wink-nlp stopword flags only feed intent detection (`analysis.has()`); the title is raw text left over after a few regex replacements.
2. A meeting only becomes a meeting request when there is no time range.
3. Nothing captures context (project, event, meeting).
4. Command verbs are hard-coded in two places.
5. Tests use a fake wink runtime, and `docs/demo/quickAdd.py` has drifted from the JS parser.

---

## Phase 0: Baseline and test harness

*Effort: S · Files: `backend/test/quickAddParser.test.js`, `backend/package.json`*

- Add the baseline failures above as failing tests first.
- Add `wink-nlp` and `wink-eng-lite-web-model` as devDependencies so a handful of tests run against the real stopword flags instead of the fake runtime.
- Create a shared test helper with a fixed clock (Tue 1 Dec 2026) and a golden-case table format: `{ input, expect }`.

**Done when:** the new failing cases are committed and the helper is in use.

---

## Phase 1: Slot-consuming pipeline

*Effort: M · Files: `quickAddParser.js` · Depends on: Phase 0*

Refactor so every extractor consumes its span (the technique `extractWhen` already uses):

```
normalize → strip command frame → consume slots
  (time, duration, when, modality, room, instructor)
→ trim leftover → detect context → classify intent
```

- Move the time, duration, modality, room and instructor regexes into consuming extractors; drop the duplicated strip lists.
- Keep every existing output shape; add `action: null` and `context: null` fields for later phases.
- Extend time parsing:
  - noon, `12nn`, midnight
  - `8 to 10`, `from 8am till 10am`
  - 24-hour times such as `13:00-14:30`
  - start plus duration: `8am for 2 hours` gives an end time
- Time must be extracted **before** any stopword trimming, otherwise the "to" in "8am to 10am" disappears.

**Done when:** all existing and new tests pass with no behavior change except the new time forms.

---

## Phase 2: Filter wordy requests

*Effort: S–M · Depends on: Phase 1*

Use three tiers instead of deleting every stopword:

| Tier | Handling | Examples |
|---|---|---|
| Frame phrases | Removed anywhere | please, pls, kindly, can/could/would you, I need/want to, help me, for me, paki |
| Function words | Trimmed at the edges only | a, an, the, on, at, for, to, my, ng, sa, ang, yung |
| Content words | Kept | "with Ana", "capstone project" |

- Clean the Taglish stopword list: "the" is in it by mistake, and "may" collides with the English modal.
- Apply the same cleaning to delete subjects through `cleanSubject`.

**Expected results**

- `please add a meeting on Thursday 8am to 10 am` → **Meeting**, Thursday 08:00–10:00
- `schedule me a meeting with Ana on Friday 2pm-3pm` → **Meeting with Ana**

**Done when:** every Phase 0 title case produces a clean title.

---

## Phase 3: Verb detection

*Effort: M · Depends on: Phase 2*

A lexicon yields `action`, matched after the frame phrase and anywhere in the sentence (this fixes "can you cancel…"):

| Action | Verbs |
|---|---|
| `add` | add, create, make, set up, schedule, book, put, plan, block off, reserve, magdagdag, idagdag, gawa, lagay |
| `cancel` | cancel, delete, remove, drop, clear, scrap, kanselahin, alisin, burahin |
| `find_time` | find, suggest, look for, when can we, what time works, hanap |
| `unsupported` | move, reschedule, edit, rename |

- Separate the verb "schedule" from the noun ("class schedule") by position and by whether an article or "me" follows.
- Use wink's POS tag as a fallback for unknown leading verbs.
- Routing matrix:
  - `add` + time + day → block
  - `add` or `find_time` + meeting context + no time → Smart Schedule
  - `cancel` → delete
  - no verb, bare form (`CS321 Mon 1-2pm`) → block, as today
  - `unsupported` → friendly "moving blocks isn't supported yet" message instead of a generic error
- Replace the hard-coded `^cancel|delete|remove` regex.
- Make error messages depend on the action, for example "Add a time" for a missing time range, rather than the generic three-example hint.

**Done when:** the full verb table has passing tests in English and Taglish.

---

## Phase 4: Context detection

*Effort: M · Depends on: Phase 3*

| Context | Trigger words |
|---|---|
| meeting | meeting, meet, mtg, sync, huddle, standup, catch-up, call, 1:1, reunion, usap |
| project | project, capstone, thesis, deliverable, milestone, defense, group work |
| event | event, seminar, webinar, workshop, orientation, activity, practice |
| class | class, lecture, lab, recitation, course |
| study | study, review, exam, quiz |

- Add a `context` field to results.
- If the leftover text is empty, the title defaults to the context label ("Meeting", "Project", "Event"). Otherwise the context noun stays in the title ("Project meeting").
- A meeting with an explicit time becomes a weekly block titled "Meeting". A meeting without a time still goes to Smart Schedule.
- **Decision gate:** first check whether the events schema has a category column. Persisting `context` with per-context default colors would need migration `019` plus a change to `routes/schedules.js`. Keep it parser-only until decided.

**Done when:** each context has tests with and without extra title text.

---

## Phase 5: Examples as a single source of truth

*Effort: M · Files: new `frontend/scripts/quickAddExamples.js`, `pages/builder.html`, `pages/setup.html`, `frontend/css/quick-add.css` · Depends on: Phases 2–4*

Create a list of `{ category, text, expect }` entries consumed by four places:

1. A rotating placeholder, replacing "Type your Quick Add request here."
2. "Try an example" chips that fill the input. They are real buttons with `aria-label`s and appear in both dialogs, with the setup dialog limited to block examples.
3. Random suggestions in the error message.
4. Parser tests, so every example is also a regression test.

Also generate `docs/demo/quickAddInput.txt` from this list.

### Example catalog (about 30 entries)

**Weekly classes**
- `CS321 Mon/Wed 1-2:30pm rm 402 Sir Reyes`
- `BIO lunes 8-9am`
- `Calculus TTh 10-11:30am`
- `create a lab class on Friday 1pm to 4pm`

**Meetings with an explicit time**
- `please add a meeting on Thursday 8am to 10am` → Meeting
- `schedule me a meeting with Ana on Friday 2pm-3pm` → Meeting with Ana
- `set up a team sync Mon 4-5pm online`

**Meeting requests (Smart Schedule)**
- `find time for team mtg 2 hrs this week`
- `schedule me a meeting tomorrow afternoon 1 hr`
- `may meeting tayo bukas ng hapon, 1 hr`

**Projects**
- `add capstone project work Sat 9am-12pm`
- `block project time Tue/Thu 3-5pm`
- `schedule a project meeting Wednesday 2-4pm` → Project meeting

**Events**
- `add org event this weekend 1pm to 5pm`
- `put a workshop on Sat 10am to 2pm online`
- `seminar Fri 9am-12nn onsite`

**Weekly context**
- `Gym weekdays 6-7am in the morning`
- `Review bukas ng hapon 1-3`
- `CS321 tomorrow 1-2pm`

**Cancel**
- `cancel my class tomorrow`
- `please remove Tuesday Math 210`
- `kanselahin ang CS321 sa Lunes`

**Taglish**
- `gawa ka ng meeting sa Huwebes 8am hanggang 10am`
- `lagay mo ang Math 210 sa Martes 9-10:30am`

**Graceful failures**
- `move my Friday class to Monday` → "moving blocks isn't supported yet"
- `random sentence without time` → suggestions

**Done when:** every example's `expect` passes in the test suite.

---

## Phase 6: Robustness and cleanup

*Effort: S–M · Depends on: Phases 1–5*

- Make wink an **optional enhancement**: if the esm.sh import fails (offline or CDN outage), fall back to the lexicon instead of showing a hard error.
- Port or retire `docs/demo/quickAdd.py`; it still references `quickAdd.js`, a file that no longer exists.
- Update `docs/schemas/SCHEDULA_NLP_SCHEMA.md` with the action, context and filler rules.
- Confirm `.github/workflows/ci.yml` runs the parser tests.
- Check the dialog changes at mobile width and in dark mode (`dark-theme.css`).

**Done when:** Quick Add works with the wink import blocked and CI is green.

---

## Phase summary

| Phase | Goal | Effort | Depends on | Status |
|---|---|---|---|---|
| Done | Weekly-context detection (tomorrow, weekdays, week context, day parts) | M | none | Complete |
| 0 | Failing baseline tests and real-wink harness | S | none | Open |
| 1 | Slot-consuming pipeline, extra time forms | M | 0 | Open |
| 2 | Stopword and filler filtering | S–M | 1 | Open |
| 3 | Verb detection and intent routing | M | 2 | Open |
| 4 | Context detection | M | 3 | Open |
| 5 | Examples as source of truth, dialog UI | M | 2–4 | Open |
| 6 | Wink fallback, demo and docs cleanup | S–M | 1–5 | Open |

---

## Cross-cutting notes

- **Weekly blocks only.** The schema supports recurring weekly blocks, so "a meeting Thursday 8–10am" becomes a weekly block, not a one-off event. Dated one-off events would be a separate feature touching the schema, builder and ML service.
- **Risks**
  - Global stopword removal breaks time ranges and "meeting with Ana", which is why Phase 2 uses tiers.
  - Short day codes like `MW` and `WF` could misfire on odd titles.
  - Day-part words can eat titles like "Night Shift"; the adjacency rule limits this.
  - "Weekly" is currently dropped from titles such as "Weekly Standup" (it sets `recurring: true` instead). Decide whether to keep the word.
- **Total effort:** roughly 3–4 focused days across the five remaining PRs, with Phases 2–3 carrying the most user-visible value.
