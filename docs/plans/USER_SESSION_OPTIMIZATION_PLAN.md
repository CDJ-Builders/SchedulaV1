# Implementation Plan: Reduce `/api/user-session` Calls (SchedulaV1)

**Audience:** AI coding agent (Claude Code / Codex / Cursor) working in the `SchedulaV1` repo.
**Goal:** Cut `GET /api/user-session` traffic and the per-request database cost of authentication, without changing auth security semantics.

---

## 1. Findings the plan is based on

| # | Finding | Location |
|---|---------|----------|
| F1 | `initAuth()` runs on every page load (multi-page app, 10 pages + `admin/index.html` include `auth.js`) and always calls `/user-session`, even when `localStorage.user` is present. | `frontend/scripts/auth.js` ~L251-L335 |
| F2 | `profile.js` and `setup.js` call `/user-session` again right after `initAuth()` already did. | `profile.js:26`, `setup.js:91` |
| F3 | Both pages refetch the session after a `PUT /user/profile` only to read back data they just sent. | `profile.js:100`, `setup.js:117` |
| F4 | `authenticateToken` runs an `UPDATE refresh_tokens SET last_activity_at…` on **every** authenticated request, then `getSession` runs a second query (users + profiles join). | `backend/middleware/auth.js`, `backend/services/userService.js:4` |
| F5 | Access token TTL is 15 min. Expiry costs 3 requests: 401 → `/refresh` → retry. | `backend/services/authService.js:13`, `frontend/scripts/auth.js` ~L70-L140 |
| F6 | Prod global rate limit is 100 req / 15 min / IP, so wasted calls matter on shared IPs. | `backend/config/env.js:30` |

## 2. Guardrails (do NOT change)

- **Do not put `role`/`access`/`email` into the JWT.** `requireRole` intentionally reads role from the DB (see `backend/test/adminAccess.test.js`).
- Do not change JWT payload shape, token lifetimes, the 7-day session cap, or refresh-token rotation semantics.
- Keep `GET /api/user-session` and its response shape (`{ user_id, email, access, name, timezone, locale, working_hours }`).
- Keep `file:` protocol support (`redirectWithToken` / `window.name` handoff in `auth.js`).
- Backend remains the source of truth for authorization. Client-side caching affects UI display only.
- Scripts are cache-busted with `?v=` query strings. **Bump the version on every script you modify in every HTML file that references it** (all 10 `pages/*.html` plus `admin/index.html` for `auth.js`).

## 3. Delivery rules

- One phase = one commit (ideally one PR). Phases 1-4 are independent enough to ship separately; Phase 5 is optional.
- Branch: `dev/session-cache`.
- Run `cd backend && npm test` before each commit. CI runs the same.
- Add or update tests with the phase that changes the behavior.
- Update docs in the same commit as the behavior change (see Phase 6).

---

## Phase 0: Baseline (10 minutes)

1. Start the app locally, log in, open DevTools → Network, filter `user-session`.
2. Record the number of `/user-session` calls for this flow: login → home → builder → plotter → teams → profile (load, edit name, save) → home.
3. Save the numbers in the PR description as "before". Expected today: about 1 per page load, 2 on profile/setup, plus 1 after each profile save.

---

## Phase 1: Backend. Stop writing to the DB on every request (F4)

**File:** `backend/middleware/auth.js`

**Change:** Replace the unconditional `UPDATE … SET last_activity_at` with a single stateless query that still validates the session on every request but only writes `last_activity_at` if it is older than 60 seconds.

```sql
WITH valid AS (
  SELECT 1 FROM refresh_tokens
   WHERE session_id = $1 AND user_id = $2
     AND revoked_at IS NULL AND deleted_at IS NULL
     AND expires_at > CURRENT_TIMESTAMP
     AND created_at > CURRENT_TIMESTAMP - INTERVAL '7 days'
), touched AS (
  UPDATE refresh_tokens
     SET last_activity_at = CURRENT_TIMESTAMP
   WHERE session_id = $1 AND user_id = $2
     AND revoked_at IS NULL AND deleted_at IS NULL
     AND expires_at > CURRENT_TIMESTAMP
     AND created_at > CURRENT_TIMESTAMP - INTERVAL '7 days'
     AND (last_activity_at IS NULL
          OR last_activity_at < CURRENT_TIMESTAMP - INTERVAL '60 seconds')
  RETURNING 1
)
SELECT EXISTS (SELECT 1 FROM valid) AS valid;
```

**Implementation notes**
- The old code used `result.rowCount` to decide validity. The new query always returns one row; use `result.rows[0].valid` instead. Keep the existing 401 `"Session expired"` and 500 `"Unable to verify session"` responses.
- Before changing anything, `grep -rn "last_activity_at" backend/` **including `.sql` files** and report whether anything reads it (admin stats, views, retention). Throttle in all cases; do not remove the column or the write.
- Make the middleware unit-testable without a real DB, following the existing injection pattern used in `requireRole` tests: e.g. export a factory `createAuthenticateToken({ query, verify })` and keep `authenticateToken` as the default instance built from `pool` and `jwt.verify`.

**Tests (`backend/test/authMiddleware.test.js`, `node:test`)**
- Missing token → 401 `Access denied`.
- Invalid/expired JWT → 401.
- JWT without `session_id` → 401 `Session expired`.
- Query returns `valid: false` → 401 `Session expired`.
- Query returns `valid: true` → `req.user` set and `next()` called.
- Query throws → 500 `Unable to verify session`.

**Acceptance:** all existing tests pass; a revoked session is still rejected on the very next request.

---

## Phase 2: Backend. Return the updated user from `PUT /api/user/profile` (F3)

**Files:** `backend/routes/user.js`, `backend/services/userService.js` (no change expected to `updateProfile` itself)

**Change:** After `updateProfile` succeeds, return the fresh session payload alongside the existing message:

```js
router.put('/user/profile', asyncHandler(async (req, res) => {
  await userService.updateProfile(req.user.user_id, req.body);
  const user = await userService.getSession(req.user.user_id);
  res.json({ message: 'Profile updated successfully', user });
}));
```

**Notes**
- Keep `message` for backward compatibility. Existing callers ignore extra fields.
- This adds one SELECT server-side but removes a full HTTP round trip plus its auth middleware query on the client.

**Tests:** add a test for the route handler or a thin service-level test confirming the response contains `message` and `user.user_id`.

**Acceptance:** `PUT /api/user/profile` response includes `user` in the same shape as `GET /api/user-session`.

---

## Phase 3: Frontend. Shared session module with TTL cache and single-flight (F1, F2)

**File:** `frontend/scripts/auth.js` (loaded on every page, and it already uses the refresh-aware patched `window.fetch`).

**3a. Add `window.APP_SESSION`** above `initAuth()`:

```js
const SESSION_TTL_MS = 5 * 60 * 1000; // set to 0 to restore the old always-fetch behavior
let sessionInflight = null;

function readCachedUser() {
  try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; }
}
function isSessionFresh(user = readCachedUser()) {
  return Boolean(user) && SESSION_TTL_MS > 0 && Date.now() - (user._syncedAt || 0) < SESSION_TTL_MS;
}
function storeSession(user) {
  const stamped = { ...user, _syncedAt: Date.now() };
  localStorage.setItem('user', JSON.stringify(stamped));
  return stamped;
}
async function getSession({ force = false } = {}) {
  const cached = readCachedUser();
  if (!force && isSessionFresh(cached)) return cached;
  sessionInflight ??= (async () => {
    const res = await window.fetch(`${window.APP_CONFIG.API_BASE}/user-session`, {
      headers: { Authorization: `Bearer ${getToken()}` }
    });
    if (!res.ok) {
      const error = new Error(`Session check failed (${res.status})`);
      error.status = res.status;
      throw error;
    }
    return storeSession(await res.json());
  })().finally(() => { sessionInflight = null; });
  return sessionInflight;
}
window.APP_SESSION = { get: getSession, set: storeSession, isFresh: isSessionFresh };
```

Design choices to keep:
- The stamp lives inside the cached `user` object, so every existing `localStorage.removeItem('user')` (logout, 401 handling, `background.js:108`, `popup.js`) invalidates it automatically. No new keys to clean up.
- Login and signup handlers (`auth.js` ~L466 and ~L634) store `data.user` **without** `_syncedAt`, so the first page after login does one validating fetch. Do not stamp these unless you verify the login response shape matches `getSession` exactly (`getPostLoginUrl` reads `role || access`).
- The single-flight `sessionInflight` promise prevents duplicate concurrent calls on one page.

**3b. Rewrite `initAuth()`** to use it, preserving existing behavior:

- Compute `isLandingOrAuth` / `isAdminDocument` up front (same conditions as today).
- Call `await window.APP_SESSION.get({ force: isLandingOrAuth })`.
  - **Force-validate on landing/login/signup pages**: we must not auto-redirect someone into the app on an unverified cached session.
  - On all other pages, a fresh cache means no network call.
- On success: call `populateProfileFromUser(user)` if defined; if `isLandingOrAuth`, `redirectWithToken(getPostLoginUrl(user))`.
- On error: `status === 401 || 403` → remove `token` and `user` (as today); anything else → `console.warn` + `fallbackAutologinRedirect()` (as today).
- Keep the legacy `local-dev@schedula.invalid` cleanup and the header-username population at the end unchanged.

**Tests:** extract pure helpers (`isSessionFresh` logic, TTL math) into a small testable module only if it matches the pattern used by `plotterModel.js` / `quickAddParser.js` and their tests; otherwise rely on the manual verification in Section 5.

**Acceptance:** navigating home → builder → plotter → teams within 5 minutes triggers **zero** `/user-session` calls after the first.

---

## Phase 4: Frontend. Remove redundant call sites (F2, F3)

**`frontend/scripts/profile.js`**
- L26: replace `await api('/user-session')` with `await window.APP_SESSION.get()`. Keep the cached-user fallback in the `catch`.
- L92-L100: use the `user` returned by `PUT /user/profile` (Phase 2) and call `window.APP_SESSION.set(user)`. Delete the follow-up `api('/user-session')`. Keep the existing logic that applies the typed name/email to the object and writes `localStorage`.
- Account deletion (`DELETE /user/profile`) is unchanged.

**`frontend/scripts/setup.js`**
- L91: replace with `await window.APP_SESSION.get()`.
- L110-L117 (`finishSetup`): capture the `PUT /user/profile` response and call `window.APP_SESSION.set(response.user)`. Delete the trailing `api('/user-session')`. The session payload does not include preferences, so saving preferences between the two calls does not affect it.

**Edge case:** if the `PUT` response lacks `user` (older backend during a staggered deploy), fall back to `window.APP_SESSION.get({ force: true })`.

**Acceptance:** loading `profile.html` or `setup.html` produces at most one `/user-session` call (zero if the cache is fresh). Saving a profile produces no `/user-session` call.

---

## Phase 5 (optional, higher risk): Proactive token refresh (F5)

**File:** `frontend/scripts/auth.js`, inside the patched `window.fetch`.

**Change:** Before sending a request (excluding `/api/login`, `/api/signup`, `/api/refresh`, `/api/logout`, which are already skipped), decode `exp` from the stored access token. If fewer than ~60 seconds remain and a `refreshToken` exists, run the existing refresh logic first so the request goes out with a valid token. This removes the wasted 401 round trip.

**Requirements**
- Reuse the existing `isRefreshing` / `refreshSubscribers` single-flight machinery. Do not create a second refresh path.
- Refresh tokens are **single-use** (`authService.refresh` rejects reuse with "Refresh token already used"). Multiple tabs can race. Serialize across tabs with the Web Locks API when available:
  `navigator.locks.request('schedula-refresh', async () => { /* re-read token from localStorage; if it changed since you decided to refresh, skip */ })`.
- Keep the 401 interception as the fallback path.

**Acceptance:** with a token about to expire, one request produces `/refresh` then the request itself (no 401 in the Network log).

---

## Phase 6: Docs

- `docs/schemas/SCHEDULA_BACKEND_SCHEMA.md` (~L83): document that `PUT /api/user/profile` now also returns `user`.
- `docs/admin/README.md` (~L111): note the throttled `last_activity_at` write.
- Add a short "Session caching" note (TTL constant, `force` option, `_syncedAt` stamp) wherever frontend architecture is documented.

---

## 4. Out of scope (do not implement now)

- Bootstrap endpoint that merges `/user-session` + `/preferences` + page data.
- In-memory server-side session cache (unreliable on Vercel/serverless; also complicates revocation).
- Converting the multi-page app to an SPA.
- Changing rate-limit values.

## 5. Verification checklist

| Scenario | Before | Target after |
|----------|--------|--------------|
| Login → home | 1 call | 1 call (first load validates) |
| home → builder → plotter → teams (< 5 min) | 1 per page | 0 |
| Open `profile.html` | 2 | 0-1 |
| Save profile | +1 | +0 |
| Open `setup.html` and finish | 2 + 1 | 0-1 + 0 |
| Visit `login.html` / `index.html` with a token | 1 | 1 (forced validation) |
| Authenticated requests (any endpoint) | 1 DB write each | ~1 write per 60 s per session |

Manual security checks (all must still pass):
1. Log out in tab A → in tab B, any data call returns 401 and the user is sent to login. (Cached UI may show the name for up to the TTL; no data is exposed.)
2. Revoke the session in the DB (`revoked_at = now()`) → the next API request returns 401 immediately (Phase 1 must not delay revocation).
3. Change display name on `profile.html` → header name updates without reload and without an extra `/user-session` call.
4. Admin pages and role-protected routes behave exactly as before (role still checked in the DB).
5. `file:` protocol / local-dev login handoff still works.

## 6. Rollback

- Set `SESSION_TTL_MS = 0` to restore always-fetch behavior without reverting code.
- Each phase is an isolated commit; revert individually.
- Phase 2 is additive (new field), so it is safe to deploy before the frontend changes.

## 7. Suggested order

1 → 2 → 3 → 4 → (measure) → 5 only if the 401/refresh traffic is still significant → 6.
