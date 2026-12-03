# Schedula Landing Page Demo — Implementation Plan (for AI Agent)

Repo: `CDJ-Builders/SchedulaV1` (branch `main`)
Target file: `index.html` (landing page)

## 1. Objective

Add an interactive demo section to `index.html`. It opens with a pre-filled sample week. Visitors can add, edit, and delete their own schedule blocks. The demo is entirely client-side and anonymous. It must not touch the backend, the database, or auth.

## 2. Hard constraints (do not violate)

1. **No network calls** from the demo: no `fetch` to the Express API, Neon, or the SchedulaML service.
2. **No writes to production state.** Anonymous visitors must never create DB rows, users, or sessions.
3. **Do not modify** the real Schedule Plotter, backend, routes, auth, Dockerfiles, or deployment config.
4. **Isolation.** All demo code is namespaced (`#demo`, `.demo-*` CSS classes, a single `SchedulaDemo` module or IIFE). No new globals and no collisions with existing code.
5. **No new dependencies or build step.** Vanilla HTML/CSS/JS only, so it still works as a static page on Vercel.
6. **Security.** Render user text with `textContent`, never `innerHTML`. Validate and clamp all inputs.
7. **Persistence.** Use `localStorage` wrapped in try/catch, with an in-memory fallback. Never store anything sensitive.
8. **Match the existing visual design.** Reuse the landing page's CSS variables, fonts, and spacing. Do not introduce a new theme.

## 3. Phase 0 — Discovery (read-only, no edits)

Before writing code, inspect the repo and report findings in 10 lines or fewer:

- [ ] Structure of `index.html`: sections, nav, where scripts/styles live (inline vs. files).
- [ ] CSS variables, fonts, and brand colors in use (reuse these).
- [ ] How the real Schedule Plotter renders blocks (grid, time scale, block markup/CSS). Match the look, but do not import its code.
- [ ] Whether a `public/` or static folder is served, and how Vercel serves `index.html`.
- [ ] Any existing demo/placeholder code to replace or remove.
- [ ] Existing JS conventions (ES modules vs. plain scripts, naming, comments style).

Stop and ask if the structure is unclear. Do not guess.

## 4. Deliverables

| File | Action |
|---|---|
| `index.html` | Add `<section id="demo">`, a nav link, and script/style includes |
| `demo/demo.css` | New: scoped demo styles (or an inline `<style>` block if the repo keeps styles inline) |
| `demo/demo.js` | New: demo logic |
| `README` / docs | Add a short "Landing page demo" note: what it is, that it's client-side only |

## 5. Data model

```js
// Block
{ id: string, title: string, day: 0-5 /* Mon–Sat */, start: number /* minutes from 00:00 */,
  end: number, type: 'class'|'meeting'|'break'|'commute'|'other', owner: 'me'|'alex'|'sam' }
```

- Time grid: 07:00–21:00, 30-minute snap.
- Days: Monday to Saturday (matches the SchedulaML scenario format).
- Sample data: about 8–10 blocks for `me`, with at least one deliberate overlap, plus 2–3 blocks each for two fictional teammates (`alex`, `sam`) for the group view.
- Storage key: `schedula_demo_v1`. Store `{version, blocks}` and ignore the data if the version mismatches.

## 6. Features (build in this order)

### Step 1 — Static render
- Single `render()` function draws the grid from state. State is the only source of truth.
- Verify: sample week appears and matches the Plotter's look.

### Step 2 — Add / edit / delete
- "Add block" button, plus click on an empty cell to prefill day and time.
- Modal fields: title (1–40 chars), day, start, end, type.
- Validation: end > start, within the grid range, title is non-empty after trim. Show inline error messages.
- Click a block to edit or delete it.
- Cap at **20 blocks** for `me`; show a friendly message at the limit.

### Step 3 — Conflict detection
- Two blocks conflict if on the same day and `a.start < b.end && b.start < a.end`.
- Conflicting blocks get a red outline and a warning badge, plus a summary line ("2 conflicts found").
- Conflicts are recalculated on every state change.

### Step 4 — Persistence and reset
- Save to `localStorage` on every change. Load on init with schema-version check.
- "Reset demo" button restores the sample week and clears the saved key.
- If storage throws, keep working in memory without errors.

### Step 5 — Group view toggle
- Toggle: "My schedule / Group view". In group view, overlay teammate blocks in distinct colors with a legend.
- Teammate blocks are read-only.
- Optional: highlight fully free slots shared by everyone.

### Step 6 — Responsive layout
- Desktop: 6-column week grid.
- Mobile (≤ 640px): single-day view with day tabs.
- Modal must be usable on mobile.

### Step 7 — Accessibility
- Modal: focus trap, `Esc` to close, labeled inputs, focus returns to the trigger.
- Blocks are keyboard-focusable with `aria-label` ("Database class, Monday 9:00 to 10:30").
- Color is never the only conflict indicator (use the badge and outline).
- Respect `prefers-reduced-motion`.

### Step 8 — Call to action
- Add "Sign up to save and share your schedule" linking to the real app's sign-up route. Confirm the route in Phase 0.

### Phase 2 (only after Steps 1–8 pass review)
- Drag to move and resize blocks with 30-minute snapping (pointer events, with keyboard alternative).
- A mock "Suggest best time" button using simple rule-based logic, clearly labeled "Preview". It must not claim to be the SchedulaML model.

## 7. Acceptance criteria

- [ ] Page loads with the sample week visible, with no console errors.
- [ ] Visitor can add, edit, and delete blocks; invalid input is rejected with a clear message.
- [ ] Overlaps are flagged, and the flags update live.
- [ ] Refresh keeps the visitor's blocks; Reset restores the sample.
- [ ] Works with `localStorage` disabled (private mode).
- [ ] Network tab shows **zero** requests originating from the demo.
- [ ] Works at 360px, 768px, and 1280px widths.
- [ ] Keyboard-only walkthrough is possible (add, edit, delete, close modal).
- [ ] Entering `<img src=x onerror=alert(1)>` as a title renders as plain text.
- [ ] Lighthouse accessibility score is not lower than before the change.
- [ ] No changes outside the files listed in section 4.

## 8. Testing

- Manual checklist from section 7 in Chrome and one other browser, plus mobile emulation.
- Add a small pure-function test for the conflict detector and time validation, if the repo already has a test setup. Otherwise skip, and do not add a test framework.
- Verify on a Vercel preview deployment before merging.

## 9. Git workflow

- Branch: `dev/landing-demo`.
- Small commits per step (e.g. `feat(demo): static grid render`).

## 10. Out of scope

- Real authentication, saving to the database, sharing links.
- SchedulaML integration, Canva export, or any backend work.
- Refactoring unrelated landing-page code.

## 11. Agent reporting format

After each step, report: what changed (files), how it was verified, and any assumptions made. If something in the repo contradicts this plan, stop and ask instead of working around it.
