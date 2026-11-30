# Schedula — Core Algorithm Reference

> **Scope**: This document covers the pipeline, explanation, pseudocode, and
> Big-O running time complexity for the three core scheduling algorithms in
> Schedula, grounded in the latest `main` branch.

---

## Table of Contents

1. [Individual Smart Scheduling (SchedulaML)](#1-individual-smart-scheduling-schedulaml)
2. [Team Smart Scheduling](#2-team-smart-scheduling)
3. [NLP Quick Add Parser](#3-nlp-quick-add-parser)
4. [Complexity Summary](#4-complexity-summary)

---

## 1. Individual Smart Scheduling (SchedulaML)

### Overview & Explanation

Individual Smart Scheduling recommends the top ranked meeting time slots for a
single user's weekly schedule by combining **server-side schedule grid
normalization** in Express with **ML-powered candidate scoring** in the
`schedulaml` Python service.

Instead of brute-forcing arbitrary timestamps, Express projects the user's
canonical weekly blocks (`schedule_context` JSONB) onto a fixed **6 × 15
hourly occupancy grid** (`mon`–`sat`, `07:00`–`22:00`), where each cell is
marked `'OF'` (Free), `'OL'` (Online), or `'ON'` (Onsite, taking precedence over
`'OL'`). It then attaches the user's stored preferences (preferred/avoided days,
2-hour time bins, commute time, preferred break minutes, back-to-back
tolerance, and preferred modality) and sends only normalized scheduling inputs
to `schedulaml/rank`.

Inside `schedulaml`, feasible contiguous slots of length $L$ hours are
extracted, enriched with contextual features (gaps before/after, break
shortfall, lunch overlap, extra-trip commute cost, back-to-back load, and
preference alignment), and scored using either a single L1 model (`lgb` or `gb`)
or the **L3 layered ensemble** (`predict_layered`), which blends an L2
LightGBM meta-model with a domain rule baseline and applies a soft avoidance
penalty. Finally, both `schedulaml` (`conflicts_with_grid`) and Express
(`validateServiceResponse`) verify that no returned slot intersects an
occupied cell.

**Primary source files (`main`)**
- `frontend/scripts/schedules.js` — `POST /schedules/:scheduleId/recommendations`, `renderScheduleRecommendations`, `chooseRecommendation`
- `backend/services/recommendationService.js` — `recommend`, `validateMeeting`, `buildContext`, `markWeeklyBlock`, `loadPreferences`, `requestRecommendations`, `validateServiceResponse`
- `schedulaml/app/adapter.py` — `to_model_inputs`, `conflicts_with_grid`
- `schedulaml/app/scoring.py` — `rank`
- `schedulaml/artifacts/1.1.0/features.py` — `build_candidates`, `build_features`
- `schedulaml/artifacts/1.1.0/predict_layered.py` — `predict_layered`

---

### Pipeline

```
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 1 · Request Validation (Express)                                  │
│  validateMeeting(): verify duration_minutes ∈ [60..900] (60-min steps),  │
│  modality ∈ {onsite, online}, type ∈ {project, event, meeting},          │
│  limit ∈ [1..20].                                                        │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 2 · Occupancy Grid & Preference Context (Express)                 │
│  buildContext(): load schedule_context JSONB blocks; reject if upcoming  │
│  or recurring dated events exist. markWeeklyBlock() maps each block onto │
│  a 6 × 15 grid (mon–sat, 07:00–22:00) with cell states OF / OL / ON.     │
│  loadPreferences(): load & validate user preferences.                    │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 3 · Candidate Generation (SchedulaML)                             │
│  to_model_inputs() flattens the 6 × 15 grid into 90 keys.                │
│  build_candidates() slides an L-hour window (L = duration / 60) across   │
│  each day from 07:00 to (22 - L):00, keeping slots where all L cells     │
│  equal 'OF'.                                                             │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 4 · Feature Engineering (SchedulaML)                              │
│  build_features() computes schedule-density tier, gaps before/after,     │
│  break shortfall, back-to-back counts, commute/extra-trip cost, lunch &  │
│  Saturday flags, preferred/avoided day & time-bin shares, modality match.│
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 5 · Model Inference & Layered Scoring (SchedulaML)                │
│  • L1 mode (lgb / gb): L1 model predicts score directly.                 │
│  • L3 mode (predict_layered): run L1 models (gb, lgb, rf) → z-score &    │
│    percentile-rank → compute linear pred_rule → L2 meta-model predict →  │
│    blend (0.6 × p_lgb_meta + 0.4 × pred_rule) − 0.5 avoidance penalty.   │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 6 · Safety Filter, Validation & Return (SchedulaML → Express)     │
│  Sort descending by score; filter via conflicts_with_grid() and finite   │
│  score check; take top `limit`. Express re-validates bounds & duration   │
│  in validateServiceResponse() before returning to the UI.                │
└──────────────────────────────────────────────────────────────────────────┘
```

---

### Pseudocode

```
FUNCTION individualSmartSchedule(userId, scheduleId, body):
    // ── Stage 1: Validate input ───────────────────────────────────────────
    { meeting, limit } ← validateMeeting(body)
    L ← meeting.duration_minutes / 60    // whole hours in [1..15]

    // ── Stage 2: Build 6 × 15 occupancy grid & load preferences ───────────
    blocks ← fetchScheduleContext(userId, scheduleId)
    IF hasUpcomingOrRecurringDatedEvents(userId, scheduleId):
        THROW 503 "Convert dated events to canonical weekly blocks first."

    grid ← { mon..sat: array of 15 cells initialized to "OF" }
    FOR EACH block IN blocks:
        FOR EACH weekday IN block.weekdays (excluding Sunday):
            startSlot ← floor(max(block.start, 07:00) / 60)
            endSlot   ← ceil(min(block.end, 22:00) / 60)
            cellState ← "OL" IF block.modality == "online" ELSE "ON"
            FOR h FROM startSlot TO endSlot - 1:
                // 'ON' takes precedence over 'OL' and 'OF'
                IF grid[weekday][h - 7] == "OF" OR cellState == "ON":
                    grid[weekday][h - 7] ← cellState

    prefs ← loadAndConfirmPreferences(userId)

    // ── Stage 3: Candidate generation (SchedulaML) ────────────────────────
    candidates ← []
    FOR EACH day IN ["mon", "tue", "wed", "thu", "fri", "sat"]:
        FOR s FROM 7 TO (22 - L):
            IF all cells grid[day][h - 7] == "OF" for h IN [s .. s + L - 1]:
                candidates.append({ day, start_hour: s, end_hour: s + L })

    IF candidates is EMPTY:
        RETURN { recommendations: [], warnings: ["No feasible meeting slots."] }

    // ── Stage 4: Feature engineering ──────────────────────────────────────
    featureMatrix ← buildFeatures(candidates, grid, prefs, meeting)

    // ── Stage 5: Scoring (L1 or L3 Layered Ensemble) ──────────────────────
    IF scorer == "l3":
        FOR EACH m IN ["gb", "lgb", "rf"]:
            l1Scores[m] ← predictL1(m, featureMatrix)
            zScores[m]  ← zScore(l1Scores[m])
            pctRanks[m] ← percentileRank(l1Scores[m])

        predRule ← 2*pref_day - 2*avoid_day + 2*pref_time_share
                   - 2*avoid_time_share - 1.5*break_shortfall
                   - 0.5*b2b_x_tolerance*back_to_back + modality_match
                   - extra_trip_cost/60 - 0.5*overlaps_lunch - 0.5*is_saturday

        pMeta  ← l2Model.predict([zScores, pctRanks, predRule])
        scores ← 0.6 * pMeta + 0.4 * predRule

        FOR i FROM 0 TO len(candidates) - 1:
            IF featureMatrix[i].avoid_day == 1.0 OR featureMatrix[i].avoid_time_share > 0.5:
                scores[i] ← scores[i] - 0.5
    ELSE:
        scores ← l1Model[scorer].predict(featureMatrix)

    // ── Stage 6: Sort, safety-filter & return top-k ───────────────────────
    ranked ← sort candidates by score DESC
    recommendations ← []
    FOR EACH item IN ranked:
        IF conflictsWithGrid(item.day, item.start_hour, item.end_hour, grid):
            CONTINUE
        IF NOT isFinite(item.score) AND NOT (scorer == "l3" AND len(ranked) == 1):
            CONTINUE
        recommendations.append(item)
        IF len(recommendations) == limit:
            BREAK

    validateServiceResponse(recommendations, meeting.duration_minutes)
    RETURN recommendations
```

---

### Complexity Analysis

| Stage | Operation | Time Complexity |
|---|---|---|
| Grid construction | Mark $B$ weekly blocks onto $6 \times 15$ grid | $O(B)$ |
| Dated-event check & preferences | Indexed DB queries | $O(\log N + 1)$ |
| Candidate generation | Scan $6 \times (15 - L + 1)$ slots of length $L$ | $O(D \cdot H \cdot L) = O(1)$ (fixed $6 \times 15$ grid, $C \le 90$) |
| Feature engineering | Compute fixed $F$ features for $C$ candidates | $O(C \cdot F)$ |
| ML inference | Tree ensemble evaluation across $C$ rows | $O(C \cdot T_{\text{trees}} \cdot \text{depth})$ |
| Sorting & safety filtering | Sort $C$ scored candidates + grid check | $O(C \log C)$ |

* **Overall Time Complexity**: **$O(B + C \log C)$**
  Since the weekly grid has fixed dimensions ($D = 6$ days $\times$ $H = 15$ hours), the candidate count is strictly bounded by **$C \le 90$**, making the ML scoring and sorting stages constant-bounded in practice and the overall runtime effectively **$O(B)$** in the number of user weekly blocks.
* **Space Complexity**: **$O(B + C \cdot F)$** (fixed-size 90-cell grid plus feature matrix of at most 90 rows).

---

## 2. Team Smart Scheduling

### Overview & Explanation

Team Smart Scheduling on `main` operates across two coordinated flows:

1. **Team ML Slot Recommendation (`recommendForTeam`)**:
   Loads all active team members' shared personal schedules (`schedule_shares`
   with `permission = 'read'`) plus shared `team_events`, and merges them into
   a **single union 6 × 15 occupancy grid** (`buildConsolidatedTeamContext`).
   Any hour occupied by *any* member or *any* team event is marked occupied
   (`'ON'` or `'OL'`), leaving `'OF'` only in hours where **every** member with
   a shared schedule is simultaneously free. The requesting user's preferences
   are attached, and `schedulaml` ranks the best common meeting slots.
2. **Team Proposal & Conflict-Check Pipeline (`teamsServiceCore.js` & `teams.js`)**:
   When a member proposes or accepts a team meeting slot, the frontend checks
   overlap intervals against teammates (`getTeamProposalConflicts`) and the
   user's own schedule (`getTeamProposalOwnConflicts`), while the backend
   transactionally locks the user's shared schedule (`FOR UPDATE`), verifies no
   interval overlap exists against either personal `schedule_context` blocks or
   `team_events` (`addProposalToSharedSchedule`), and writes the accepted
   commitment into `schedule_context`.

**Primary source files (`main`)**
- `backend/services/recommendationService.js` — `recommendForTeam`, `buildTeamContext`, `buildConsolidatedTeamContext`
- `backend/services/teamsServiceCore.js` — `getTeam`, `createProposal`, `respondToProposal`, `addProposalToSharedSchedule`
- `frontend/scripts/teams.js` — `getTeamProposalConflicts`, `getTeamProposalOwnConflicts`
- `frontend/scripts/teamProposals.js` — `requestRecommendations`, `renderTeamRecommendations`

---

### Pipeline

```
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 1 · Membership & Shared Context Load (Express / PostgreSQL)       │
│  buildTeamContext(): verify caller membership, fetch all members'        │
│  read-shared schedules (schedule_shares + schedule_context) and all      │
│  team_events for the group. Reject if any shared schedule has upcoming   │
│  dated events.                                                           │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 2 · Union Occupancy Grid Construction (Express)                   │
│  buildConsolidatedTeamContext(): initialize a single 6 × 15 grid to 'OF'.│
│  Mark every member's weekly blocks and every team_event onto the grid.   │
│  An hour stays 'OF' iff ALL shared schedules & team events are free.     │
│  Warn if any team member has not shared a schedule.                      │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 3 · ML Ranking of Common Free Slots (SchedulaML)                  │
│  Attach caller's preferences and invoke requestRecommendations() (/rank) │
│  on the consolidated union grid; merge context & model warnings.         │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 4 · Proposal Creation & Transactional Conflict Guard              │
│  User selects a recommended slot and submits a proposal.                 │
│  • Client pre-checks member/self overlap (getTeamProposalConflicts).     │
│  • Server locks caller's shared schedule (FOR UPDATE), checks half-open  │
│    interval overlap (start < blockEnd && end > blockStart) against both  │
│    personal blocks and team_events, and commits commitment to JSONB.     │
└──────────────────────────────────────────────────────────────────────────┘
```

---

### Pseudocode

```
// ── Part A: Team ML Slot Recommendation ───────────────────────────────────

FUNCTION teamSmartSchedule(userId, teamId, body):
    { meeting, limit } ← validateMeeting(body)

    // Stage 1: Verify membership & fetch shared schedules + team events
    assertMembership(teamId, userId)
    memberSchedules ← fetchReadSharedSchedulesForTeam(teamId)
    teamEvents      ← fetchTeamEvents(teamId)

    IF anySharedScheduleHasUpcomingDatedEvents(memberSchedules):
        THROW 503 "Shared schedule contains dated events."

    // Stage 2: Build consolidated union occupancy grid
    unionGrid ← { mon..sat: array of 15 cells initialized to "OF" }
    FOR EACH row IN memberSchedules:
        FOR EACH block IN row.configuration:
            markWeeklyBlock(unionGrid, block)   // marks 'OL' or 'ON'

    FOR EACH event IN teamEvents:
        markWeeklyBlock(unionGrid, event)

    // Stage 3: Rank common free slots via SchedulaML
    prefs    ← loadAndConfirmPreferences(userId)
    context  ← { occupancy: unionGrid, preferences: prefs, warnings }
    response ← callSchedulaMLRank(context, meeting, limit)
    RETURN response

// ── Part B: Transactional Conflict Check on Proposal Accept/Create ────────

FUNCTION addProposalToSharedSchedule(client, teamId, userId, proposal):
    schedule ← lockSharedScheduleForUpdate(client, teamId, userId)
    IF alreadySaved(schedule.configuration, proposal):
        RETURN schedule.id

    // Check personal shared schedule blocks on matching weekday
    FOR EACH block IN schedule.configuration:
        IF proposal.weekday IN block.weekdays:
            IF proposal.start < block.end AND proposal.end > block.start:
                THROW 409 "Overlaps with personal block"

    // Check existing team events on matching weekday
    teamEvents ← fetchTeamEventsForWeekday(client, teamId, proposal.weekday)
    FOR EACH ev IN teamEvents:
        IF proposal.start < ev.end AND proposal.end > ev.start:
            THROW 409 "Overlaps with team event"

    appendCommitmentBlock(schedule.configuration, proposal)
    upsertScheduleContext(client, schedule.id, schedule.configuration)
    RETURN schedule.id
```

---

### Complexity Analysis

| Stage | Operation | Time Complexity |
|---|---|---|
| Shared context fetch | Query shared schedules for $M$ members & $E$ team events | $O(M \cdot B_m + E)$ |
| Union grid construction | Mark each member's blocks & team events onto $6 \times 15$ grid | $O(M \cdot B_m + E)$ |
| SchedulaML ranking | Candidate extraction ($C \le 90$), features, ML inference, sort | $O(C \log C)$ ($C \le 90$) |
| Proposal conflict check | Scan caller's $B_{\text{self}}$ blocks + $E_{\text{day}}$ team events | $O(B_{\text{self}} + E_{\text{day}})$ |

* **Overall Time Complexity**: **$O(M \cdot B_m + E + C \log C)$**
  Where $M$ = number of team members, $B_m$ = average shared blocks per member, $E$ = team events, and $C \le 90$ = feasible common slots on the $6 \times 15$ grid. Because $C$ is bounded by a constant (90), the runtime scales linearly as **$O(M \cdot B_m + E)$** with total team schedule size.
* **Space Complexity**: **$O(M \cdot B_m + E)$** to hold the fetched schedule blocks before projection onto the fixed 90-cell union grid.

---

## 3. NLP Quick Add Parser

> **Branch Status on `main`**: The NLP Quick Add parser (`quickAdd.js`) is
> **not yet merged into `main`** (it resides on feature branches such as
> `adrian/quickadd` and `new-page-tests`). On `main`, schedule creation and
> smart recommendations use the structured builder form and SchedulaML dialog
> in `frontend/scripts/schedules.js`. The specification below documents the
> Quick Add parser design and complexity for integration.

### Overview & Explanation

The NLP Quick Add parser converts a single natural-language sentence into one
of four structured scheduling intents using a deterministic, rule-based
**regex and token-extraction pipeline**:

| Intent | Example Input | Resulting Action |
|---|---|---|
| `delete` | `"Cancel my Monday CS 301"` | Removes matching weekday occurrences from blocks |
| `smart_schedule_request` | `"Find a time for capstone sync 2 hrs this week"` | Creates a `smart_schedule_request` |
| `meeting_request` | `"Meeting with Mika tomorrow 1 hr afternoon"` | Creates a `meeting_request` |
| `weekly_block` | `"CS 301 Mon Wed 9am-10:30am onsite Rm 402"` | Adds a recurring weekly block |

It first sanitizes whitespace and punctuation, extracts canonical weekday
tokens, classifies the intent in strict priority order (cancel → smart request →
meeting request → weekly block), extracts branch-specific entities (12h/24h time
ranges, durations, relative English/Tagalog dates and time-of-day hints, room
descriptions, and online/onsite modality), and validates the normalized output.

---

### Pipeline

```
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 1 · Input Sanitisation                                            │
│  cleanText(): collapse repeated whitespace, trim leading/trailing        │
│  punctuation (.,;:/-), reject empty strings.                             │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 2 · Intent Classification (Priority Decision Tree)                │
│  1. Extract canonical weekday tokens via dayMatches().                   │
│  2. Cancel verb prefix (cancel/remove/delete/drop)  → delete             │
│  3. "find/look for time" or "smart schedule"        → smart_schedule_req │
│  4. "meeting" / "mtg" / "meet"                      → meeting_request    │
│  5. Weekday tokens + valid time range               → weekly_block       │
│  6. Otherwise                                       → throw parse error  │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 3 · Branch-Specific Entity Extraction                             │
│  • Cancel: strip verb/filler/day tokens → lowercase title filter.        │
│  • Request: parseDuration(), resolve relative date (today,               │
│    tomorrow/bukas, nextWeekday, this week), map English/Tagalog          │
│    time-of-day (morning/umaga, afternoon/hapon, evening/gabi), parse     │
│    preferred start time, derive cleaned topic title.                     │
│  • Weekly Block: slice text before first day token for title, strip      │
│    days/time/title for description ("rm 402" → "Room 402"), detect       │
│    modality (online/zoom/google meet/teams → "online", else "onsite").   │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 4 · Normalisation & Validation                                    │
│  Format times to 24-hour HH:MM, enforce duration ∈ [1..1440] min and     │
│  end > start, validate YYYY-MM-DD dates, and dispatch to builder/API.    │
└──────────────────────────────────────────────────────────────────────────┘
```

---

### Pseudocode

```
FUNCTION parseQuickAdd(input):
    // ── Stage 1: Sanitise ─────────────────────────────────────────────────
    text ← cleanText(String(input))
    IF text is EMPTY: THROW "Type a schedule sentence first."

    // ── Stage 2: Extract weekdays & classify intent ───────────────────────
    days ← deduplicate(regexMatchAll(DAY_PATTERN, text) mapped to canonical names)

    IF text matches /^\s*(?:please\s+)?(?:cancel|remove|delete|drop)\b/i:
        RETURN parseCancel(text, days)

    isSmart   ← text matches /\b(?:find|look for)\s+(?:a\s+)?time\b|\bsmart schedule\b/i
    isMeeting ← text matches /\b(?:meeting|mtg|meet)\b/i
    IF isSmart OR isMeeting:
        RETURN parseRequest(text, days, isSmart)

    timeRange ← getTimeRange(text)
    IF days is NOT EMPTY AND timeRange is NOT null:
        RETURN parseClass(text, days, timeRange)

    THROW "Could not recognize schedule sentence."

FUNCTION parseCancel(text, days):
    IF days is EMPTY: THROW "Say which weekday to cancel."
    titleFilter ← cleanText(stripCancelVerbAndDayTokens(text)).toLowerCase()
    RETURN { type: "delete", weekdays: days, title_filter: titleFilter }

FUNCTION parseRequest(text, days, isSmart):
    duration ← parseDuration(text)   // 1..1440 minutes
    IF duration is null: THROW "Add a request duration."

    preferredDate ← resolveRelativeDate(text, days, today)  // tomorrow/bukas, today, nextWeekday
    windowRange   ← resolveThisWeekWindow(text, today)      // if "this week"
    timeOfDay     ← mapEnglishOrTagalogTimeOfDay(text)      // morning/umaga, afternoon/hapon, evening/gabi
    prefStartTime ← parsePreferredStartTime(text)           // HH:MM
    title         ← deriveRequestTitle(text, isSmart)       // fallback "Meeting"

    RETURN { type: isSmart ? "smart_schedule_request" : "meeting_request",
             request: { title, duration_minutes: duration, preferredDate,
                        windowRange, prefStartTime, timeOfDay, weekdays: days } }

FUNCTION parseClass(text, days, timeRange):
    firstDayIdx ← indexOfFirstDayToken(text)
    title       ← cleanText(text[0 .. firstDayIdx]).stripLeadingActionVerbs()
    IF title is EMPTY: THROW "Include a class or block name before the weekday."

    description ← cleanText(stripDaysTimeAndTitle(text)).normalizeRoomLabels()
    modality    ← "online" IF text matches /\b(?:online|zoom|google meet|teams)\b/i ELSE "onsite"

    RETURN { type: "weekly_block",
             block: { title, description, weekdays: days,
                      start_time: formatHHMM(timeRange.start),
                      end_time:   formatHHMM(timeRange.end), modality } }
```

---

### Complexity Analysis

| Stage | Operation | Time Complexity |
|---|---|---|
| Input sanitisation | Whitespace/punctuation regex replacements | $O(L)$ |
| Intent classification | Fixed sequence of 3–4 regex tests | $O(L)$ |
| Entity extraction | Fixed number of regex scans/replacements + $O(1)$ date math | $O(L)$ |
| Normalisation & validation | String formatting & bounds checks | $O(1)$ |

* **Overall Time Complexity**: **$O(L)$**, where $L$ is the character length of the input string (bounded by 1000 characters in backend validation, making it $O(1)$ in practice).
* **Space Complexity**: **$O(L)$** for intermediate cleaned substrings and matched token arrays (at most 7 weekday tokens).

---

## 4. Complexity Summary

| Algorithm | Time Complexity | Space Complexity | Primary Bottleneck |
|---|---|---|---|
| **Individual Smart Scheduling (SchedulaML)** | $O(B + C \log C)$ *(effectively $O(B)$ since $C \le 90$)* | $O(B + C \cdot F)$ | Mapping $B$ weekly blocks & running ML inference on $\le 90$ grid slots |
| **Team Smart Scheduling** | $O(M \cdot B_m + E + C \log C)$ *(effectively $O(M \cdot B_m + E)$)* | $O(M \cdot B_m + E)$ | Loading & projecting $M$ members' shared blocks and $E$ team events onto the $6 \times 15$ union grid |
| **NLP Quick Add Parser** | $O(L)$ | $O(L)$ | Linear regex passes over input sentence of length $L$ |

**Legend**: $B$ = user weekly blocks, $C$ = feasible slots ($\le 90$), $F$ = model feature count, $M$ = team members, $B_m$ = blocks per member, $E$ = team events, $L$ = input string length.
