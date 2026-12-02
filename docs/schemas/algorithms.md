# Schedula — Core Algorithm Reference

> **Scope**: This document covers the pipeline, explanation, pseudocode, and
> Big-O running time complexity for the three core scheduling algorithms in
> Schedula, grounded in the latest `main` branch.

**Operational views:** [SchedulaML pipeline](diagrams/schedulaml-pipeline.html) · [Quick Add parser](diagrams/quick-add-process.html).

![SchedulaML recommendation pipeline](diagrams/schedulaml-pipeline.svg)

**Mermaid chart:**

```mermaid
flowchart LR
  meeting["01 · Meeting<br/>duration · type"] --> context["02 · Context<br/>schedule · preferences"]
  context --> occupancy["03 · Occupancy<br/>6 × 15 · ON/OL/OF"]
  occupancy --> ml["04 · SchedulaML<br/>features · rank"]
  ml --> validate["05 · Validate<br/>bounds · conflicts"]
  validate --> slots["06 · Slots"]
  guards["Fail closed: dated-event 503, invalid modality, or model failure<br/>No silent fallback; recheck every returned slot"] -.->|guard| ml
```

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
    // ── Stage 1: Validate input · O(1) ────────────────────────────────────
    { meeting, limit } ← validateMeeting(body)
    L ← meeting.duration_minutes / 60    // whole hours in [1..15]

    // ── Stage 2: Grid/context · O(B + Q), Q = 6 × 15 fixed cells ──────────
    blocks ← fetchScheduleContext(userId, scheduleId) // O(B) to materialize rows; DB latency excluded
    IF hasUpcomingOrRecurringDatedEvents(userId, scheduleId):
        THROW 503 "Convert dated events to canonical weekly blocks first."

    grid ← { mon..sat: array of 15 cells initialized to "OF" } // O(Q)
    FOR EACH block IN blocks:
        FOR EACH weekday IN block.weekdays (excluding Sunday):
            startSlot ← floor(max(block.start, 07:00) / 60)
            endSlot   ← ceil(min(block.end, 22:00) / 60)
            cellState ← "OL" IF block.modality == "online" ELSE "ON"
            FOR h FROM startSlot TO endSlot - 1:
                // 'ON' takes precedence over 'OL' and 'OF'
                IF grid[weekday][h - 7] == "OF" OR cellState == "ON":
                    grid[weekday][h - 7] ← cellState

    prefs ← loadAndConfirmPreferences(userId) // DB latency excluded

    // ── Stage 3: Candidate generation · O(D × H × L), bounded by 6 × 15 ──
    candidates ← []
    FOR EACH day IN ["mon", "tue", "wed", "thu", "fri", "sat"]:
        FOR s FROM 7 TO (22 - L):
            IF all cells grid[day][h - 7] == "OF" for h IN [s .. s + L - 1]:
                candidates.append({ day, start_hour: s, end_hour: s + L })

    IF candidates is EMPTY:
        RETURN { recommendations: [], warnings: ["No feasible meeting slots."] }

    // ── Stage 4: Feature engineering · O(C × F) ──────────────────────────
    featureMatrix ← buildFeatures(candidates, grid, prefs, meeting)

    // ── Stage 5: Scoring · O(C × R × d), plus O(C log C) percentile ranks ─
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

    // ── Stage 6: Sort/filter · O(C log C) + O(C) ─────────────────────────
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

The pseudocode annotations use $B$ for weekly blocks, $Q=90$ for occupancy
cells, $C$ for feasible candidates, $F$ for features per candidate, and $R$
and $d$ for tree count and maximum tree depth. Combining the stages gives
$O(B + Q + DHL + CF + CRd + C\log C)$. Since $Q$, $D=6$, $H=15$, $F$, $R$,
and $d$ are fixed by the deployed grid/model, and $C\le90$, the in-memory
bound simplifies to $O(B)$. Database/network latency is separate.

| Stage | Operation | Time Complexity |
|---|---|---|
| Grid construction | Clip and mark $B$ weekly blocks on the fixed 90-cell grid | $O(B)$ |
| Candidate generation | Scan candidate windows across $D=6$ days and $H=15$ hours | $O(DHL)=O(1)$ for the fixed grid; $C \le 90$ |
| Feature engineering | Compute $F$ features for each of $C$ candidates | $O(CF)$ |
| ML inference | Evaluate $R$ trees of maximum depth $d$ for each candidate | $O(CRd)$ |
| Sorting & safety filtering | Sort scores and recheck each candidate against the grid | $O(C\log C + C)$ |
| Database/network reads | Fetch schedule and preferences | Data-dependent; latency is excluded from in-memory algorithm bounds |

* **Overall in-memory time**: $O(B + C(F + Rd + \log C))$. With the deployed grid dimensions, feature set, model bundle, and $C \le 90$ fixed, this simplifies to **$O(B)$** as schedule size grows.
* **Space complexity**: $O(B + CF + Q)$, where $Q=90$ is the fixed occupancy grid.

#### Sample workload scenarios

For the scenario expressions below, each block scan or candidate operation is treated as one abstract work unit. The model parameters $F$, $R$, and $d$ are kept explicit because they depend on the deployed feature and model bundle. Database and network latency are excluded.

| Scenario | Parameters | Substituted time complexity |
|---|---|---|
| Typical personal schedule | $B=24$, $C=60$ | $O(24 + 60(F + Rd + \log_2 60)) = O(24 + 60(F + Rd + 5.91))$ |
| Dense schedule with few openings | $B=75$, $C=18$ | $O(75 + 18(F + Rd + \log_2 18)) = O(75 + 18(F + Rd + 4.17))$ |
| Empty grid with all windows available | $B=0$, $C=90$ | $O(90(F + Rd + \log_2 90)) = O(90(F + Rd + 6.49))$ |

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
    { meeting, limit } ← validateMeeting(body) // O(1)

    // Stage 1: Fetch contexts · O(M × B_m + E) to materialize records
    assertMembership(teamId, userId)
    memberSchedules ← fetchReadSharedSchedulesForTeam(teamId)
    teamEvents      ← fetchTeamEvents(teamId)

    IF anySharedScheduleHasUpcomingDatedEvents(memberSchedules):
        THROW 503 "Shared schedule contains dated events."

    // Stage 2: Build union grid · O(M × B_m + E + Q), Q = 90 fixed cells
    unionGrid ← { mon..sat: array of 15 cells initialized to "OF" }
    FOR EACH row IN memberSchedules:
        FOR EACH block IN row.configuration:
            markWeeklyBlock(unionGrid, block)   // marks 'OL' or 'ON'

    FOR EACH event IN teamEvents:
        markWeeklyBlock(unionGrid, event)

    // Stage 3: Rank slots · O(C × (F + R × d + log C)); C ≤ 90
    prefs    ← loadAndConfirmPreferences(userId)
    context  ← { occupancy: unionGrid, preferences: prefs, warnings }
    response ← callSchedulaMLRank(context, meeting, limit)
    RETURN response

// ── Part B: Transactional Conflict Check on Proposal Accept/Create ────────

FUNCTION addProposalToSharedSchedule(client, teamId, userId, proposal):
    schedule ← lockSharedScheduleForUpdate(client, teamId, userId)
    IF alreadySaved(schedule.configuration, proposal):
        RETURN schedule.id

    // Check personal blocks · O(B_self)
    FOR EACH block IN schedule.configuration:
        IF proposal.weekday IN block.weekdays:
            IF proposal.start < block.end AND proposal.end > block.start:
                THROW 409 "Overlaps with personal block"

    // Check same-day team events · O(E_day)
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
| Shared context processing | Read and project $M$ members with average $B_m$ blocks and $E$ team events | $O(MB_m + E)$ after data is loaded |
| Union grid construction | Mark blocks and events on the fixed 90-cell grid | $O(MB_m + E)$ |
| SchedulaML ranking | Generate $C$ candidates, compute $F$ features, evaluate $R$ trees of depth $d$, and sort | $O(C(F + Rd + \log C))$, $C \le 90$ |
| Proposal conflict check | Scan caller's $B_{\text{self}}$ blocks and $E_{\text{day}}$ events | $O(B_{\text{self}} + E_{\text{day}})$ when accepting a slot |

* **Recommendation time**: $O(MB_m + E + C(F + Rd + \log C))$. With fixed grid/model dimensions and $C \le 90$, this simplifies to **$O(MB_m + E)$** as team schedule size grows.
* **Proposal acceptance** adds $O(B_{\text{self}} + E_{\text{day}})$ for the transactional conflict guard.
* **Full recommendation + acceptance flow**: $O(MB_m + E + C(F + Rd + \log C) + B_{\text{self}} + E_{\text{day}})$; with fixed grid/model dimensions, $O(MB_m + E + B_{\text{self}} + E_{\text{day}})$.
* **Space complexity**: $O(MB_m + E + CF + Q)$, where $Q=90$ is the fixed union grid.

#### Sample workload scenarios

The examples cover recommendation generation. If the user accepts a slot, add the proposal-conflict scan shown above. Database/network latency is excluded.

| Scenario | Parameters | Substituted recommendation time complexity |
|---|---|---|
| Small study group | $M=5$, $B_m=18$, $E=8$, $C=60$ | $O(5\cdot18 + 8 + 60(F + Rd + 5.91)) = O(98 + 60(F + Rd + 5.91))$ |
| Medium project team | $M=20$, $B_m=32$, $E=45$, $C=24$ | $O(20\cdot32 + 45 + 24(F + Rd + 4.58)) = O(685 + 24(F + Rd + 4.58))$ |
| Large team with no common opening | $M=60$, $B_m=45$, $E=180$, $C=0$ | $O(60\cdot45 + 180) = O(2{,}880)$ |

---

## 3. NLP Quick Add Parser

### Overview & Explanation

The browser Quick Add parser converts one natural-language request into a
structured result using a slot-consuming pipeline. The input is limited to 240
characters. Wink NLP supplies token, stopword, and part-of-speech data when it
loads; a deterministic lexicon and regular-expression path handles requests if
the optional import is unavailable.

| Result intent | Example | Result |
|---|---|---|
| `block` | `please add a meeting on Thursday 8am to 10am` | Weekly block titled “Meeting” on Thursday, 08:00–10:00 |
| `meeting` | `find time for team mtg 2 hrs this week` | Smart Schedule request with title, duration, and constraints |
| `delete` | `please remove Tuesday Math 210` | Cancellation request for Tuesday, subject “Math 210” |
| `error` | `move my Friday class to Monday` | Action-specific unsupported-operation message |

The parser's `action` field identifies `add`, `cancel`, `find_time`, or
`unsupported`; `context` identifies meeting, project, event, class, study, or
no context. A meeting with a weekday and time becomes a weekly block. A meeting
request without a complete weekly slot, or an explicit `find_time` request,
routes to Smart Schedule. Project and event context is passed through to the
Smart Schedule type. The data model remains weekly-block based; this parser does
not persist a separate one-off event type.

**Primary source files**
- `frontend/scripts/quickAddParser.js` — normalization, analysis, slot extraction, and intent routing
- `frontend/scripts/quickAddExamples.js` — shared examples, placeholders, chips, and parser suggestions
- `frontend/scripts/schedules.js` — builder dialog and Smart Schedule integration
- `frontend/scripts/setup.js` — setup dialog integration
- `backend/test/quickAddParser.test.js` — fixed-clock golden cases using the real Wink runtime
- `docs/demo/quickAdd.js` and `docs/demo/quickAddInput.txt` — runnable parser demo

---

### Pipeline

```
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 1 · Normalize and Bound Input                                     │
│  NFKC, normalize quotes/dashes/whitespace; empty input and inputs over   │
│  240 characters return an error.                                         │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 2 · Build Token Analysis                                          │
│  Normalize Taglish schedule terms; use Wink token/lemma/stem/stopword/   │
│  POS data when available, otherwise use the built-in token lexicon.     │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 3 · Detect Request Frame, Action, and Context                     │
│  Remove polite/request framing; match action verbs and context lexicons; │
│  use Wink POS as a fallback for an unknown leading command verb.         │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 4 · Extract and Consume Slots                                     │
│  Parse time range first (including noon/12nn/midnight, 24-hour times,    │
│  and start + duration); then duration, relative date/week/day, weekday,  │
│  day part, modality, room, and instructor. Remove each matched span.     │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  STAGE 5 · Clean Title and Route Result                                  │
│  Trim request/function words from the leftover title. Route cancel to   │
│  delete; unsupported edits to a friendly error; complete weekday + time │
│  to a block; meeting/find-time requests to Smart Schedule; all other     │
│  inputs to an error with shared example suggestions.                    │
└──────────────────────────────────────────────────────────────────────────┘
```

---

### Pseudocode

```
FUNCTION parseQuickAdd(input, now):
    text ← normalizeInput(input)                 // NFKC, punctuation, whitespace
    IF text is EMPTY: RETURN error("Type a schedule request first.")
    IF length(text) > 240: RETURN error("Keep Quick Add under 240 characters.")

    runtime ← await loadOptionalWink()            // null if CDN import fails
    analysis ← buildAnalysis(text, runtime)        // Taglish normalization + tokens/POS
    framedText ← stripRequestFrames(text)          // please, can you, paki, etc.
    context ← detectContext(framedText)
    hasMeetingCue ← meetingContextPatternMatches(framedText)
    actionInfo ← detectAction(framedText, analysis)
    action ← actionInfo.action OR null

    // Time is consumed before title cleanup so range words such as "to" remain.
    timeRange ← extractTimeRange(framedText, timeOfDayHint(framedText))
    duration ← extractDuration(framedText)
    remaining ← consume(framedText, timeRange, duration)
    when ← extractWhen(remaining, now, timeRange)
    remaining ← consume(remaining, when)
    modality ← extractAndConsumeModality(remaining)
    room ← extractAndConsumeRoom(remaining)
    instructor ← extractAndConsumeInstructor(remaining)
    title ← cleanTitle(removeAction(remaining, actionInfo))

    IF action == "unsupported":
        RETURN error(action, context, when, "Moving blocks isn’t supported yet.")

    IF action == "cancel":
        subject ← cleanSubject(title)
        RETURN { intent: "delete", action, context, when, subject }

    IF hasMeetingCue AND
       (action == "find_time" OR timeRange is null OR when.weekdays is empty):
        RETURN { intent: "meeting", action, context, when, title,
                 durationMinutes: duration, constraints: inferConstraints(when),
                 needsDuration: duration is null }

    IF timeRange exists AND when.weekdays is not empty AND action != "find_time":
        IF title is EMPTY AND context is not null: title ← titleCase(context)
        IF title is EMPTY: RETURN error("Add a class or event name to the request.")
        block ← { title, description: join(room, instructor),
                  weekdays: when.weekdays, start_time: timeRange.start,
                  end_time: timeRange.end, modality: modality OR "onsite" }
        blocks ← []
        FOR EACH weekday IN when.weekdays:
            copy ← clone(block)
            copy.weekdays ← [weekday]
            blocks.append(copy)
        RETURN { intent: "block", action, context, when, blocks }

    RETURN error(action, context, when, actionSpecificMessage(),
                 examples: getRandomSharedExamples())
```

---

### Complexity Analysis

Let $L$ be normalized input characters (maximum 240), $T$ be the number of
Wink/fallback tokens, and $K$ be the fixed number of regex rules and slot
extractors. Here $T=O(L)$ and $K$ does not grow with input size.

| Stage | Operation | Time Complexity |
|---|---|---|
| Normalize and tokenize | Fixed string passes plus optional Wink or fallback tokenization | $O(L + T)=O(L)$ |
| Frame/action/context detection | $K$ fixed pattern scans | $O(KL)=O(L)$ |
| Slot extraction | Fixed time, duration, when, modality, room, and instructor scans | $O(KL)=O(L)$ |
| Clean title/subject | Repeatedly split and remove edge function words | $O(T^2)$ worst case in the current implementation |
| Build result | Format time/date and copy at most seven weekdays | $O(1)$ with the weekday set bounded by 7 |

* **Warm per-request time**: **$O(L + T^2)$**, which is **$O(L^2)$ worst case** because $T=O(L)$. The repeated edge-word cleanup is the quadratic term; ordinary requests use only a small number of cleanup iterations.
* **Input-bound effect**: since $L \le 240$, the parser's in-memory work has a fixed upper input size in this application. This is a bounded workload, not a claim that the algorithm is asymptotically linear.
* **Cold-start cost**: the first optional Wink ESM import/model initialization is a separate startup cost and is excluded from per-request complexity. If it fails, the built-in tokenizer/lexicon continues with $O(L)$ analysis.
* **Space complexity**: **$O(L + T)=O(L)$** for normalized strings, token records, matched spans, and result fields.

#### Sample workload scenarios

The table uses actual normalized character lengths and token counts from the demo's local Wink model. The numeric proxy is $L+T^2$; it illustrates how the bound changes with request size and is not a measured wall-clock time or exact operation count.

| Scenario | Sample input | Parameters | Complexity expression and scale proxy |
|---|---|---|---|
| Short weekly block | `CS321 Mon 8-9am` | $L=15$, $T=5$ | $O(15 + 5^2)$; proxy $L+T^2=40$ |
| Wordy meeting block | `please add a meeting on Thursday 8am to 10am` | $L=44$, $T=9$ | $O(44 + 9^2)$; proxy $L+T^2=125$ |
| Smart Schedule request | `find time for team mtg 2 hrs this week` | $L=38$, $T=9$ | $O(38 + 9^2)$; proxy $L+T^2=119$ |


---

## 4. Complexity Summary

| Algorithm | Time Complexity | Space Complexity | Primary Bottleneck |
|---|---|---|---|
| **Individual Smart Scheduling (SchedulaML)** | $O(B + C(F + Rd + \log C))$ *(effectively $O(B)$ with fixed $C \le 90$ and fixed model)* | $O(B + CF + Q)$ | Projecting $B$ weekly blocks and scoring up to 90 candidate slots |
| **Team Smart Scheduling** | $O(MB_m + E + C(F + Rd + \log C))$ *(effectively $O(MB_m + E)$ with fixed grid/model)* | $O(MB_m + E + CF + Q)$ | Projecting member blocks/events onto the 90-cell union grid |
| **NLP Quick Add Parser** | $O(L + T^2)$ *(worst case $O(L^2)$; $L \le 240$)* | $O(L + T)$ | Repeated edge-word cleanup after the fixed linear NLP and slot-extraction passes |

**Legend**: $B$ = user weekly blocks; $C$ = feasible slots ($\le 90$); $F$ = feature count per candidate; $R$ = trees evaluated per candidate; $d$ = maximum tree depth; $Q=90$ = fixed occupancy-grid cells; $M$ = team members; $B_m$ = average blocks per member; $E$ = team events; $B_{\text{self}}$ and $E_{\text{day}}$ = caller blocks and same-day team events scanned on proposal acceptance; $L$ = Quick Add input characters ($\le 240$); $T$ = Quick Add token count.
