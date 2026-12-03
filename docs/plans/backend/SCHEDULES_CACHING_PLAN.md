# Implementation Plan: Faster `/api/schedules` via Caching (SchedulaV1)

**Audience:** AI coding agent (Claude Code / Codex / Cursor) working in the `SchedulaV1` repo.
**Goal:** Make schedule lists load faster and cost less, using (a) a cheaper query and smaller payloads, (b) server-side conditional GET (HTTP 304), and (c) a client stale-while-revalidate cache for instant first paint, with **no stale-data bugs** and no cross-user leakage.

This plan is independent of `USER_SESSION_OPTIMIZATION_PLAN.md`. If both are in flight, note that both touch `frontend/scripts/auth.js` (different spots), so merge them in order.

---

## 1. Findings the plan is based on

| # | Finding | Location |
|---|---------|----------|
| S1 | `GET /api/schedules` returns every schedule **with its full weekly `configuration` and every dated event**. One endpoint, one heavy shape, no way to ask for less. | `backend/services/scheduleService.js:171` (`listSchedules`) |
| S2 | The query does `LEFT JOIN events` then `GROUP BY s.id, sc.context`. This repeats the context JSON once per event row and groups on a `jsonb` column, which is more work than needed. | same |
| S3 | `teams.js` calls `/schedules` **3 times** (page load, share modal, join modal) but only reads `id`, `title`, `group_id`. | `teams.js:432`, `:669`, `:719`; fields used at `:416-434`, `:597`, `:670-681`, `:720-730` |
| S4 | Builder and Plotter genuinely need `configuration` and `events` (`plotter.js:347`, `:618`; `schedules.js` `duplicateSchedule` requires `source.events`). | `schedules.js:508`, `plotter.js:103` |
| S5 | **`schedules.updated_at` is not enough to detect changes.** Event writes and schedule-context writes bump only `events.updated_at` / `schedule_context.updated_at` (triggers are per table). Team commitment acceptance writes `schedule_context` directly. An ETag based on `schedules.updated_at` alone would serve stale data. | `001_schedula_schema.up.sql` (triggers); `teamsServiceCore.js:737` |
| S6 | Production is Vercel (frontend, `/api/*` rewrite) → Render **free** plan (Singapore) → Neon. Free Render services sleep and can take about a minute to wake, so cold-start latency dwarfs query time. A client cache that paints immediately hides it. | `vercel.json`, `render.yaml`, `backend/config/env.js:33` |
| S7 | Responses have no explicit `Cache-Control`. Express adds only a weak body-hash ETag, so the DB query and JSON build run on every request even when the browser would get a 304. | `backend/routes/schedules.js:24` |

## 2. Guardrails (do NOT change)

- **Never emit `public` or `s-maxage` on authenticated responses.** Vercel proxies `/api/*`; shared caching would leak one user's schedules to another. Use `Cache-Control: private, no-cache` plus `Vary: Authorization`.
- Keep the default response of `GET /api/schedules` (no query string) **byte-for-byte compatible**: same fields, same order (`updated_at DESC`).
- Authentication still runs on every request, including 304s. Caching must never skip `authenticateToken`.
- Writes stay uncached. Do not cache POST/PUT/DELETE or `/schedules/:id/recommendations`.
- Client cache must be keyed by `user_id` and cleared on logout/401, so a second user on the same browser never sees the first user's data.
- Bump or add the `?v=` query string on every script you modify or add, in every HTML file that loads it.

## 3. Delivery rules

- One phase = one commit. Phases 1-3 are backend-only and safe to ship first. Phases 4-5 are frontend.
- Run `cd backend && npm test` before each commit.
- Kill switches (document them): `SCHEDULES_CONDITIONAL_GET=off` (env var, backend) and `SCHEDULE_CACHE_ENABLED = false` (constant, frontend store).

---

## Phase 0: Baseline (10 minutes)

1. Run locally with the demo seed. In DevTools → Network, filter `schedules`.
2. Record request count, response size, and Time for: Builder load, Plotter load, Teams load (then open Share modal, then Join modal), and a repeat visit to each.
3. Optionally run `EXPLAIN (ANALYZE, BUFFERS)` on the current `listSchedules` SQL for a user with many events.
4. Put the numbers in the first PR as "before".

---

## Phase 1: Backend. Cheaper query and a `summary` view (S1, S2, S3)

**Files:** `backend/services/scheduleService.js`, `backend/routes/schedules.js`

**1a. Rewrite the full-view query** to aggregate events in a lateral subquery. This keeps identical output but avoids the per-event row multiplication and the `GROUP BY` on `jsonb`:

```sql
SELECT s.id, s.owner_user_id, s.group_id, s.title, s.timezone, s.color,
       COALESCE(sc.context, '[]'::jsonb) AS configuration,
       s.created_at, s.updated_at,
       COALESCE(ev.events, '[]'::jsonb) AS events
  FROM schedules s
  LEFT JOIN schedule_context sc
         ON sc.schedule_id = s.id AND sc.deleted_at IS NULL
  LEFT JOIN LATERAL (
        SELECT jsonb_agg(to_jsonb(e) - 'event_window' - 'category' - 'location'
                         ORDER BY e.start_at) AS events
          FROM events e
         WHERE e.schedule_id = s.id AND e.deleted_at IS NULL
       ) ev ON TRUE
 WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL
 ORDER BY s.updated_at DESC
```

This uses the existing `idx_events_active_schedule_start` index. No migration is needed.

**1b. Add `view` to `listSchedules(userId, { view = 'full' } = {})`.** For `summary`, return only:

```sql
SELECT id, owner_user_id, group_id, title, timezone, color, created_at, updated_at
  FROM schedules
 WHERE owner_user_id = $1 AND deleted_at IS NULL
 ORDER BY updated_at DESC
```

**1c. Route:** parse `req.query.view`. Allowed values: `full` (default) and `summary`. Anything else → 400 `{ error: "Invalid view" }`.

**Verification (required):** on the demo seed, run the old and new full-view queries for the same user and confirm the JSON output is identical (same keys, same event order). Put the comparison in the PR.

**Tests:** route-level test for `view` validation (400 on unknown value), and that `summary` omits `configuration` and `events`.

---

## Phase 2: Backend. Conditional GET with a change fingerprint (S5, S7)

**Files:** `backend/services/scheduleService.js` (new `getSchedulesFingerprint`), `backend/utils/etag.js` (new), `backend/routes/schedules.js`

**2a. Fingerprint query.** Hash `(id, updated_at)` pairs across all three tables for this user's active rows. This is robust against the S5 gap and against out-of-order commit timestamps, and it is far cheaper than building the JSON:

```sql
SELECT md5(concat_ws('|',
  (SELECT COALESCE(string_agg(s.id::text || s.updated_at::text, ',' ORDER BY s.id), '')
     FROM schedules s
    WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL),
  (SELECT COALESCE(string_agg(sc.schedule_id::text || sc.updated_at::text, ',' ORDER BY sc.schedule_id), '')
     FROM schedule_context sc JOIN schedules s ON s.id = sc.schedule_id
    WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL AND sc.deleted_at IS NULL),
  (SELECT COALESCE(string_agg(e.id::text || e.updated_at::text, ',' ORDER BY e.id), '')
     FROM events e JOIN schedules s ON s.id = e.schedule_id
    WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL AND e.deleted_at IS NULL)
)) AS fingerprint
```

- For `view=summary`, only the first subquery matters; use a schedules-only variant.
- Soft deletes set `deleted_at` (and the trigger bumps `updated_at`), so the row drops out of the hash and the fingerprint changes. Good.

**2b. ETag helpers (`backend/utils/etag.js`):**
- `buildSchedulesEtag(view, fingerprint)` → `"schedules-v1-<view>-<fingerprint>"` (the `v1` lets you bust all caches if the response shape changes).
- `etagMatches(ifNoneMatchHeader, etag)` → handles `*`, comma-separated lists, and the weak prefix `W/` (compression middleware can weaken ETags).

**2c. Route:**

```js
router.get('/schedules', asyncHandler(async (req, res) => {
  const view = parseView(req.query.view);              // 400 on invalid
  res.set({ 'Cache-Control': 'private, no-cache', 'Vary': 'Authorization' });
  if (process.env.SCHEDULES_CONDITIONAL_GET !== 'off') {
    const fingerprint = await scheduleService.getSchedulesFingerprint(req.user.user_id, view);
    const etag = buildSchedulesEtag(view, fingerprint);
    res.set('ETag', etag);
    if (etagMatches(req.get('If-None-Match'), etag)) return res.status(304).end();
  }
  res.json(await scheduleService.listSchedules(req.user.user_id, { view }));
}));
```

- Compute the fingerprint **before** the list query. If data changes in between, the body is newer than the ETag, which only causes one harmless extra refetch. The reverse can't happen.
- Because `ETag` is set explicitly, Express will not generate its own.
- Browsers revalidate automatically with `If-None-Match` because of `no-cache`, so this layer works with zero client changes.

**Tests (`backend/test/schedulesEtag.test.js`, `node:test`):**
- `etagMatches`: exact match, weak (`W/"…"`) match, list, `*`, mismatch, missing header.
- Route with a stubbed service: matching `If-None-Match` → 304 and `listSchedules` is **not** called; non-matching → 200 with `ETag`, `Cache-Control: private, no-cache`, `Vary: Authorization`.
- `SCHEDULES_CONDITIONAL_GET=off` → always 200.
- Make the handler testable the same way as the auth middleware (factory with injected `scheduleService`).

**Production check (manual, after deploy):** confirm in the browser Network tab that the second visit shows **304** through the Vercel rewrite.

---

## Phase 3: Frontend. Use the summary view in Teams (S3)

**File:** `frontend/scripts/teams.js`

- Change the three calls (`:432`, `:669`, `:719`) from `api('/schedules')` to `api('/schedules?view=summary')`.
- Keep the existing `Array.isArray(result) ? result : result.schedules` handling and the `group_id` filter.
- Fields needed (`id`, `title`, `group_id`) are all in the summary view.
- Bump `teams.js?v=` in `pages/teams.html`.

**Acceptance:** Teams still lists personal schedules in all three places; response size per call drops sharply for users with many events.

---

## Phase 4: Frontend. Stale-while-revalidate store (S6)

**New file:** `frontend/scripts/schedulesStore.js` (loaded **after `auth.js`** and **before** the page script on `builder.html`, `plotter.html`, `teams.html`). It must use `window.fetch` so the existing 401 → refresh interception still applies. (Plotter does not load `api.js`, so do not depend on `APP_API`.)

**Design**
- Stores the **raw response text** per `(user_id, view)` in `localStorage` under `schedula.schedules.v1:<user_id>:<view>`, plus a small in-memory map and an in-flight promise map (single-flight per view).
- `user_id` comes from the cached `user` object. If absent, do not cache.
- Max age 24 h (discard older), max size about 1.5 MB per entry (skip caching if larger), every storage call wrapped in try/catch (quota, private mode).
- Comparing raw text tells whether fresh data differs from what was painted, with no header access needed (works for same-origin prod and for `localhost:3001` dev).

```js
window.APP_SCHEDULES = {
  /** Resolves { list, changed, hadCache }. Calls onCached(list) immediately if a cached copy exists. */
  async load({ view = 'full', onCached, maxAgeMs = 0 } = {}) { /* ... */ },
  /** Drop cached copies for the current user (call after any write). */
  invalidate() { /* ... */ },
  /** Remove every cached copy for every user (logout / 401). */
  clear() { /* ... */ }
};
```

Behavior of `load`:
1. Read cache. If present, call `onCached(JSON.parse(raw))` right away (instant paint, hides Render/Neon cold starts).
2. If `maxAgeMs` is set and the cache is younger than that, resolve with it and skip the network (used by Teams modals to avoid back-to-back refetches).
3. Otherwise fetch `/schedules?view=<view>` (browser sends `If-None-Match`; unchanged data is a cheap 304 served from the HTTP cache), write the cache, and resolve `{ list, changed: raw !== cachedRaw, hadCache }`.
4. On network failure with a cache present, resolve with the cached list and `changed: false` (offline-tolerant) while still surfacing the error to the page via a `stale: true` flag.

**Wiring**

- **Builder (`schedules.js`, `loadBuilderSchedules`, ~L506):** split the body into `applySchedules(list)`. Call `load({ view: 'full', onCached: applySchedules })`; after it resolves, re-apply only if `changed`.
  - **Dirty guard:** re-applying calls `selectSchedule(...)`, which resets form inputs. If the user has started editing since the cached paint, do **not** overwrite; show a non-blocking notice ("Your schedules changed elsewhere. Reload to see the latest."). Use the builder's existing dirty/unsaved flag if there is one; otherwise set a flag on the first input event after the cached paint.
- **Plotter (`plotter.js`, `loadPlotterSchedules`, ~L102):** same pattern. Normalize with `normalizeBlocks` on a fresh parse for each paint (never share mutated objects between cached and fresh paints). Guard on a pending `saveTimer` or an `editSnapshot`.
- **Teams (`teams.js`):** use `load({ view: 'summary', onCached })` for the page load, and `load({ view: 'summary', maxAgeMs: 30000 })` in the two modals.

**Script tags:** add `schedulesStore.js?v=<date>` to the three pages and bump the versions of `schedules.js`, `plotter.js`, `teams.js`.

**Acceptance:** second visit to Builder/Plotter paints schedules before any network response arrives (verify with DevTools throttling set to "Offline" after one online visit: the page still shows the last-known schedules).

---

## Phase 5: Invalidation and logout hooks (correctness)

**5a. Invalidate after every successful write**, so the next page never paints a stale first view:
- `schedules.js`: create (~L572), duplicate/PUT/POST event calls (~L589-L614), save (~L846-L861), delete (~L1099).
- `plotter.js`: PUT in `persistConfiguration` (~L585).
- `setup.js`: onboarding create/PUT/DELETE (~L129-L149).
- Team flows that write a commitment into a personal schedule (server side: `teamsServiceCore.js:737`): grep `teamProposals.js` / `teams.js` for the accept/commit endpoints and invalidate after success.
- Where the pages don't load the store, call through a safe wrapper: `window.APP_SCHEDULES?.invalidate?.()`.

**5b. Clear on logout and on auth failure.** Add a tiny `clearScheduleCache()` to `utils.js` (loaded on every page) that removes all `schedula.schedules.v1:*` keys from `localStorage`. Call it wherever `localStorage.removeItem('user')` happens:
- `auth.js` `clearLocalSession` and the 401/403 branch in `initAuth`
- `popup.js` `handleLogout`
- `background.js` (~L108)

**Tests / checks:** manual (Section 5 checklist). Optionally unit-test the key-building and max-age logic if you extract it as a pure helper.

---

## Phase 6: Docs

- `docs/schemas/SCHEDULA_BACKEND_SCHEMA.md`: document `GET /api/schedules?view=full|summary`, the `ETag` / `If-None-Match` / 304 behavior, and the cache headers.
- Add a short "Schedule caching" note: fingerprint tables, kill switches, client store key format, and invalidation rule ("every write path must call `invalidate()`").

---

## 4. Backlog / out of scope for now

- Lazy-loading `events` for Builder (only `duplicateSchedule` needs them) or paginating events by date range.
- A server-side in-memory cache (unreliable across instances; the fingerprint + 304 gives most of the benefit).
- Keeping the Render free instance warm (external uptime ping) to reduce cold starts.
- Changing `API_RATE_LIMIT` values.

## 5. Verification checklist

| Scenario | Before | Target after |
|----------|--------|--------------|
| Teams load, then open Share and Join modals | 3 full-payload requests | 1 summary request + cache hits (≤30 s) |
| Repeat visit, data unchanged | full query + full JSON every time | 304, no list query, near-zero body |
| Builder/Plotter repeat visit | blank until response | cached schedules painted immediately, then revalidated |
| Edit in Plotter → open Builder | n/a | Builder shows the edited data (cache was invalidated) |
| Accept a team proposal → open Plotter | n/a | New commitment block visible (fingerprint covers `schedule_context`) |
| Event add/edit/delete → reload | n/a | Reflects the change (fingerprint covers `events`) |

Security and correctness checks (all must pass):
1. `curl -i` an authenticated `/api/schedules`: headers include `Cache-Control: private, no-cache`, `Vary: Authorization`, an `ETag`; no `public` or `s-maxage` anywhere.
2. Re-send with `If-None-Match` set to that ETag → `304`; change data (e.g., add an event) → `200` with a new ETag.
3. Log in as user A, view schedules, log out, log in as user B in the same browser: B never sees A's schedules, and `schedula.schedules.v1:*` keys for A are gone after logout.
4. Expired/revoked session: `/schedules` still returns 401 (auth is not skipped by the 304 path).
5. Builder dirty guard: with a throttled network, type into a form after the cached paint; the late fresh response must not reset the form.
6. Default `GET /api/schedules` (no query string) response matches the pre-change output exactly.

## 6. Rollback

- Backend: `SCHEDULES_CONDITIONAL_GET=off` disables 304 handling without a deploy of code; each phase is a separate revertable commit.
- Frontend: set `SCHEDULE_CACHE_ENABLED = false` in `schedulesStore.js` to make `load()` always fetch and never read or write storage.
- Changing the ETag prefix from `v1` to `v2` instantly invalidates every client's HTTP-cached copy if a response-shape bug ever ships.

## 7. Suggested order

1 → 2 → (measure, ship backend) → 3 → 4 → 5 → 6. Do 5 in the same release as 4; never ship the client store without the invalidation and logout hooks.
