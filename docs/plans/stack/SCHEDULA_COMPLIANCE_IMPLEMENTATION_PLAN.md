# Schedula Compliance Implementation Plan

**Repo:** `CDJ-Builders/SchedulaV1`
**Goal:** Reduce legal exposure around (1) minors, (2) Google Fonts, (3) session replay, (4) third-party IP leaks, (5) audit-log retention and API access logging, and (6) what gets shipped to production.
**Decisions made:** 18+ minimum age; 180-day audit-log retention (including an API access log for the admin view); no extra DLSU-D / instructor privacy review required; `docs/` and unrelated files excluded from the Vercel deploy but kept on GitHub. See Appendix C.
**Note:** This is an engineering plan, not legal advice. Have an adviser or the DLSU-D Data Protection Officer confirm the legal choices (marked **DECISION**).

---

## 0. Audit Summary

| Area | Status | Evidence |
|---|---|---|
| Age limits for minors | **Gap** | No age/DOB field. Signup = email + password + Terms checkbox. Terms and Privacy modals (`frontend/scripts/footer.js`) never mention minors. `users` table has no attestation column. |
| Google Fonts | **Gap** | `frontend/css/landing.css` (line 1) and `frontend/css/background.css` (line 1) `@import` Bricolage Grotesque from `fonts.googleapis.com`. `background.css` loads on every app page plus admin. No local font files exist. |
| Session replay | **Clean in code** | No Hotjar, Clarity, FullStory, LogRocket, rrweb, Sentry, or analytics packages. No `sendBeacon`. No screen-recording APIs. |
| Other third-party loads | **Gap** | `cdnjs.cloudflare.com` (html2canvas, `pages/plotter.html`), `cdn.jsdelivr.net` (exceljs, `frontend/scripts/scheduleExcel.js`), `esm.sh` (wink-nlp + model, `frontend/scripts/quickAddParser.js`), Google Fonts in `docs/schemas/diagrams/*`. |
| CSP | **Gap** | Public pages: `helmet({ contentSecurityPolicy: false })`. Admin CSP (in `backend/db-server.js` and `vercel.json`) still allows `fonts.googleapis.com` / `fonts.gstatic.com`. |
| Audit log retention | **Gap** | `backend/config/adminRetention.js` defaults `ADMIN_AUDIT_RETENTION_DAYS` to **365**; target is 180. `admin_audit_log` stores `ip` + `user_agent` for admin/system actions only. Request metrics are aggregate (route, status class, latency) with no user or IP, so there is currently **no per-API-call log** for the admin view. |
| Deploy contents | **Gap** | No `.vercelignore` or `outputDirectory`. Backend source, SQL migrations, `schedulaml/`, `docs/`, `scripts/`, `session-files/`, `neon.ts`, and Docker files are all candidates to be served publicly under `/schedula/...` on Vercel. |
| Privacy Policy | **Gap** | Doesn't name processors (Vercel, Render, Neon), doesn't disclose IP/user-agent stored in `audit_log` / `admin_audit_log`, doesn't mention localStorage tokens, no children's section. |

**Not verifiable from code (check manually):** Vercel Web Analytics / Speed Insights toggles, Render and Neon log add-ons, the SchedulaML Google Form.

---

## 1. Execution Order

1. **Phase 1**: Self-host fonts and vendor third-party scripts (highest exposure, easiest fix)
2. **Phase 8**: Ship only what the site needs to Vercel (small change, removes public exposure of backend, SQL and docs)
3. **Phase 2**: CSP lockdown (makes Phases 1 and 8 enforceable)
4. **Phase 3**: Age gate (18+)
5. **Phase 7**: Audit-log retention (180 days) and API access log
6. **Phase 4**: Session replay and tracking guardrails
7. **Phase 5**: Policy text, one combined edit and version bump
8. **Phase 6**: CI guard and verification

---

## Phase 1: Self-Host Fonts and Vendor Scripts

### 1.1 Fonts (Bricolage Grotesque)

1. Install the package or download the files:
   ```bash
   npm i @fontsource-variable/bricolage-grotesque
   ```
2. Copy the needed woff2 files into `frontend/fonts/` and keep the OFL license file next to them.
3. Add to `frontend/css/theme.css` (or a new `fonts.css` imported from it):
   ```css
   @font-face {
     font-family: "Bricolage Grotesque";
     src: url("../fonts/bricolage-grotesque-latin-wght-normal.woff2") format("woff2-variations");
     font-weight: 300 800;
     font-stretch: 75% 100%;
     font-display: swap;
   }
   ```
   Match the weight, width, and optical-size ranges to what the Google URL requested (`opsz 12..96`, `wdth 75..100`, `wght 300..800`). If the fontsource build doesn't include the `opsz` axis, subset or download the full variable file instead.
4. **Delete** the `@import url('https://fonts.googleapis.com/...')` line from:
   - `frontend/css/landing.css`
   - `frontend/css/background.css`
5. Add preload on `index.html`, `pages/login.html`, `pages/signup.html`:
   ```html
   <link rel="preload" href="/frontend/fonts/bricolage-grotesque-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
   ```
   (Adjust the path for the `/schedula/` rewrite in `vercel.json`.)
6. `frontend/css/profile.css` lists "Plus Jakarta Sans" as a fallback. It is not loaded anywhere, so remove it or self-host it too.

### 1.2 Docs diagrams

`docs/schemas/diagrams/*.html|svg` import Instrument Serif, Geist, and Geist Mono from Google.
**Decision:** `docs/` is excluded from the production deploy (Phase 8), so these no longer reach site visitors. Optional cleanup: self-host the fonts or switch to system font stacks so anyone opening the diagrams locally also makes no Google request.

### 1.3 Vendor third-party scripts

| Current | Action |
|---|---|
| `html2canvas@1.4.1` from cdnjs (`pages/plotter.html:261`) | `npm i html2canvas`, copy `dist/html2canvas.min.js` to `frontend/vendor/`, change the `<script src>` |
| `exceljs@4.4.0` from jsDelivr (`scheduleExcel.js:15`) | Copy `dist/exceljs.min.js` to `frontend/vendor/`, update `EXCELJS_CDN_URL` to the local path (rename the constant) |
| `wink-nlp@2.4.0` and `wink-eng-lite-web-model@1.8.1` from esm.sh (`quickAddParser.js:70-71`) | Bundle (esbuild/Vite) or copy ESM builds into `frontend/vendor/`; load by local URL. Lazy-load the model so it doesn't slow first paint. |

Keep exact versions pinned. Record each vendored library, version, and license in `frontend/vendor/README.md`.

**Done when:** DevTools, Network tab, filter "third-party" shows **zero** non-own-origin requests on every page.

---

## Phase 2: CSP Lockdown

### 2.1 Remove Google from the admin CSP
- `backend/db-server.js` (`adminPageHelmet`): drop `https://fonts.gstatic.com` from `fontSrc` and `https://fonts.googleapis.com` from `styleSrc`.
- `vercel.json` (`/admin/(.*)` header): same removal.

### 2.2 Add a CSP to public pages
Add to the `vercel.json` `/(.*)` headers block (public pages are served by Vercel; the Express `helmet` CSP is disabled):

```
Content-Security-Policy:
  default-src 'self';
  base-uri 'self';
  script-src 'self';
  style-src 'self' 'unsafe-inline';
  font-src 'self';
  img-src 'self' data: blob:;
  connect-src 'self';
  form-action 'self';
  frame-ancestors 'none';
  object-src 'none'
```

Notes:
- `connect-src 'self'` works because `/api/*` is rewritten through Vercel to Render, so the browser only talks to your Vercel origin.
- If any page uses inline `<script>`, move it to a file or use nonces/hashes. Test every page.
- `blob:` in `img-src` is for html2canvas/PNG export. Remove it if unused.
- Start with `Content-Security-Policy-Report-Only` for a day, fix violations, then enforce.

### 2.3 Extra headers (same block)
```
Referrer-Policy: strict-origin-when-cross-origin   (already set; consider "same-origin" or "no-referrer")
Permissions-Policy: camera=(), microphone=(), geolocation=(), display-capture=()
```
`display-capture=()` also blocks screen-recording APIs, which supports Phase 4.

---

## Phase 3: Age Gate and Minors

### 3.1 Minimum age (decided): 18+

18+ matches the age of majority in the Philippines and avoids building a parental-consent flow. Everything below implements 18+.

### 3.2 Signup UI (`pages/signup.html`, `frontend/scripts/auth.js`)
- Add a required checkbox beside the Terms checkbox: **"I confirm I am 18 years old or older."**
- Keep the **Create Account** button disabled until both boxes are checked (the existing `signup-terms-checkbox` gating logic at `auth.js` ~line 700 can be extended).
- Do **not** collect a DOB unless your adviser requires it (data minimization).

### 3.3 Backend
New migration, e.g. `backend/sql/migrations/0XX_age_attestation.up.sql`:
```sql
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS age_attested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS terms_version TEXT;
```
(plus a matching `.down.sql`)

- `POST /api/signup` (`backend/routes/auth.js`): require `ageConfirmed === true`, otherwise return 400.
- On `verifySignup` (`authService.js`, the `INSERT INTO users`), store `age_attested_at = now()` and `terms_version` (for example `'2026-12'`).
- Carry the flag through the pending-signup record so it survives the email-PIN step.
- Existing accounts: on next login, show a one-time modal to confirm 18+ and accept the updated Terms, then write the same two columns.

### 3.4 Minor-account handling
- Write a short internal procedure: if a user is reported or found to be a minor, delete the account via the existing account-deletion path and confirm by email.
- Publish a contact route for this (the existing `cdj.builders.dev@gmail.com`).

### 3.5 SchedulaML survey (Google Form)
- Add a screening question at the top: "Are you 18 or older?" with a "No" answer ending the form.
- Mirror the 18+ statement in the Informed Consent Form.
- The Google Form itself is a third-party data collector, so say so in the consent text.

---

## Phase 4: Session Replay and Tracking Guardrails

Current state is clean. This phase keeps it that way and documents it.

1. **Dashboards (manual check):**
   - Vercel: Analytics and Speed Insights off.
   - Render: no log-drain or APM add-ons sending data to third parties.
   - Neon: no query-insight or monitoring integrations you didn't intend.
2. **Technical blocks:** the Phase 2 CSP (`script-src 'self'`, `connect-src 'self'`) prevents a replay script from loading or sending data.
3. **Permissions-Policy** `display-capture=()` (Phase 2.3).
4. **Team rule** (add to `README.md` or `CONTRIBUTING.md`): no analytics, session replay, heatmap, or error-reporting SaaS (Sentry, Hotjar, Clarity, LogRocket, FullStory, PostHog, GA) without a Privacy Policy update and review first. This also applies to AI coding agents adding "quick" snippets.
5. If you ever want analytics, use first-party, cookieless, aggregate-only counts (self-hosted), with no keystroke or DOM capture and no IP storage.

---

## Phase 5: Policy Text Updates (`frontend/scripts/footer.js` → `MODAL_CONTENT`)

Update **both** modals in one pass and bump "Last Updated" and `terms_version`.

### Terms and Conditions: add
- **Eligibility:** "Schedula is intended for users 18 years of age or older. By creating an account you confirm you are at least 18. We do not knowingly permit minors to register, and may delete accounts we determine belong to minors."

### Privacy Policy: add or change
- **Children:** "Schedula is not directed to anyone under 18. We do not knowingly collect personal data from minors. If you believe a minor has created an account, contact us and we will delete it."
- **Technical data and security logs:** "For security and troubleshooting we log your IP address, browser user-agent, account ID, the API endpoint called (without its contents), the response status, and the time. These logs are visible only to authorized administrators and are automatically deleted after 180 days." Also list administrative audit events (admin actions, sign-in and password-reset events).
- **Service providers (processors):** Vercel (frontend hosting), Render (API and SchedulaML hosting, Singapore region), Neon (PostgreSQL database), and your SMTP provider (verification and reset PINs). Add where each is located and that data may be processed outside the Philippines.
- **Local storage:** "We store authentication tokens and display preferences in your browser's local storage. We do not use advertising or tracking cookies."
- **No tracking statement:** "We do not use session replay, advertising trackers, or third-party analytics. All fonts and scripts are served from our own domain."
- **Rights and contact:** access, correction, deletion, and complaint routes; mention the National Privacy Commission as the complaint authority. Add your DPO or contact name.

---

## Phase 6: CI Guard and Verification

### 6.1 CI check (`.github/workflows/no-third-party.yml`)
Fail the build if any of these appear in app code (exclude `node_modules`, `docs/`, and `package-lock.json`):
- `https?://` hosts in `*.html`, `*.css`, `*.js` under `index.html`, `pages/`, `frontend/`, `admin/` that are not in an allowlist file (`scripts/allowed-hosts.txt`, empty by default, `www.w3.org` for SVG namespaces)
- Package names in `package.json` / `backend/package.json`: `hotjar`, `clarity`, `logrocket`, `rrweb`, `fullstory`, `smartlook`, `mouseflow`, `posthog`, `sentry`, `@vercel/analytics`, `@vercel/speed-insights`, `mixpanel`, `amplitude`, `heap`, `gtag`

Sketch:
```bash
#!/usr/bin/env bash
set -e
bad=$(grep -rnIE "https?://" index.html pages frontend admin \
  --include=*.html --include=*.css --include=*.js \
  | grep -vE "w3\.org|$(paste -sd'|' scripts/allowed-hosts.txt)" || true)
[ -z "$bad" ] || { echo "$bad"; echo "Third-party host found"; exit 1; }
grep -iE "hotjar|clarity|logrocket|rrweb|fullstory|posthog|sentry|vercel/analytics" package.json backend/package.json && exit 1 || true
```

### 6.2 Manual verification checklist
- [ ] DevTools Network (Disable cache, hard reload): zero requests to non-own origins on `index`, `login`, `signup`, `setup`, `home`, `builder`, `plotter`, `teams`, `profile`, `admin`
- [ ] Fonts render correctly (check headings, weights, and the width axis)
- [ ] Plotter PNG/PDF export works; Excel import/export works; Quick Add parsing works
- [ ] No CSP violations in the console on any page
- [ ] Signup blocked without the 18+ checkbox (UI and direct API call)
- [ ] Existing user sees the one-time 18+/Terms confirmation
- [ ] Privacy/Terms modals show the new text and date
- [ ] Vercel, Render, and Neon dashboards: no analytics or replay features enabled
- [ ] `ADMIN_AUDIT_RETENTION_DAYS=180` is set on Render; the prune job deletes rows older than 180 days from both log tables
- [ ] API access log entries contain no request bodies, query strings, tokens, or schedule content
- [ ] Production URLs for `/schedula/backend/db-server.js`, `/schedula/docs/ARCHITECTURE.md`, `/schedula/neon.ts`, and `/schedula/schedulaml/` return 404; the app itself still loads

---

## Phase 7: Audit-Log Retention (180 Days) and API Access Log

### 7.1 Current state
- `admin_audit_log` (append-only via trigger) records admin and system actions with `ip` and `user_agent`.
- `retentionService.pruneExpired()` already deletes old rows daily using `ADMIN_AUDIT_RETENTION_DAYS`, default **365**.
- `middleware/metrics.js` keeps only aggregates (normalized route, status class, latency). It records no user and no IP.

### 7.2 Set retention to 180 days
1. `backend/config/adminRetention.js`: change the `auditDays` fallback from `365` to `180`.
2. `render.yaml` (`schedula-api` envVars): add `ADMIN_AUDIT_RETENTION_DAYS` with value `"180"` so the setting is explicit and not left to a default.
3. Update `docs/admin/README.md` (lines mentioning 365).
4. Existing rows older than 180 days are removed by the next daily prune. That is intended, but export anything you need to keep first.
5. Leave `error_log` (14 days) and `request_metrics_rollup` (30 days) as they are. They are shorter than 180, which is fine.

### 7.3 Is logging API calls a privacy problem?
Not by itself. Logging for security purposes is generally defensible if it is **disclosed, minimal, access-controlled, and time-limited**. It becomes a problem when it captures content or lives forever. The design below stays on the safe side:

| Log | Don't log |
|---|---|
| Timestamp, request ID, actor user ID and role, HTTP method, **normalized route** (e.g. `/api/schedules/:id`), status code, duration, IP, user-agent | Request or response bodies, query strings, headers, cookies, JWTs/refresh tokens, passwords or PINs, schedule/team/review content |

Additional minimization:
- Skip `/api/healthz` and any other high-frequency, no-value endpoints (consider `/api/user-session` polling reads).
- Show IP and user-agent only to the roles that need them (`super_admin`, `developer`).
- Admin viewing of the log is itself audited.

### 7.4 Implementation
1. **New migration** `0XX_api_access_log.up.sql` (plus `.down.sql`), as a separate table. Don't put per-request rows into `admin_audit_log`: it is append-only with a trigger and holds admin before/after diffs, and request volume would bloat it on Neon's free tier.
   ```sql
   CREATE TABLE api_access_log (
     id BIGSERIAL PRIMARY KEY,
     request_id UUID,
     actor_id UUID,
     actor_role TEXT,
     method TEXT NOT NULL,
     route TEXT NOT NULL,
     status_code SMALLINT NOT NULL,
     duration_ms INTEGER,
     ip TEXT,
     user_agent TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
   );
   CREATE INDEX idx_api_access_created_at ON api_access_log (created_at DESC);
   CREATE INDEX idx_api_access_actor ON api_access_log (actor_id, created_at DESC);
   CREATE INDEX idx_api_access_route ON api_access_log (route, created_at DESC);
   ```
2. **Middleware** `backend/middleware/accessLog.js`, mounted early (next to `requestMetrics`):
   - On `res.on('finish')`, read `req.user` (set by auth by then), reuse `normalizeRoute` from `metrics.js` (move it to a shared util), and push a row to an in-memory buffer.
   - Flush the buffer in batches every few seconds, as `metrics.flush` does. On DB failure, drop the batch. Logging must never block or fail a request.
   - Cap buffer size to avoid memory growth.
3. **Security events** in `admin_audit_log` (using `auditService.record`): login success/failure, signup verified, password reset, account deletion, role changes. Action names only, never PINs or passwords. `auditService.redact` already strips secret-like keys.
4. **Admin API:** `GET /api/admin/access-log` in `backend/routes/admin.js`, same pattern as `GET /api/admin/audit` (`pageParams`, `validateDates`, role gate), with filters for actor, route, status, and date range. Record each view in `admin_audit_log` (action `access_log.view`).
5. **Admin UI:** add an "API access" tab in `admin/` (`admin.js`, `api.js`, `index.html`) mirroring the audit tab.
6. **Retention:** in `retentionService.pruneExpired()`, add `DELETE FROM api_access_log WHERE created_at < CURRENT_TIMESTAMP - ($1 * INTERVAL '1 day')` using `retention.auditDays`, inside the existing transaction, and include the count in the `retention.prune` audit record.
7. **Tests:** unit tests that the middleware never stores bodies, query strings, or auth headers; that the prune job removes rows older than 180 days; and that non-admin roles get 403 on the endpoint.
8. **Policy:** covered in Phase 5.

---

## Phase 8: Ship Only What the Site Needs to Vercel (Keep Everything on GitHub)

### 8.1 Why
There is no `.vercelignore` or `outputDirectory`, so the repo root is the deploy. That can expose backend source, SQL migrations, `schedulaml/`, `docs/`, `scripts/`, `session-files/`, `neon.ts`, and Docker files at public URLs. The repo is public on GitHub anyway, so this isn't a secrets issue, but shipping them adds attack surface, leaks internal structure, and spreads the Google Fonts references in `docs/`.

Excluding files from the deploy does **not** remove them from GitHub. Nothing in this phase deletes anything from the repo.

### 8.2 Approach: whitelist into `dist/` (recommended)
A whitelist means new internal files never ship by accident. A `.vercelignore` is mainly honored for CLI uploads, so don't rely on it for Git-triggered deploys.

The app only needs: `index.html`, `favicon.png`, `assets/`, `frontend/`, `pages/`, `admin/`. (I found no references from these to `docs/`, `session-files/`, `schedulaml/`, or `backend/`.)

1. Add `scripts/build-public.js` that deletes `dist/` and copies exactly those paths into it.
2. Keep the existing syntax check as its own script (it reads `backend/` and `neon.ts`, which exist during a Git-triggered Vercel build because the full repo is checked out):
   ```json
   "scripts": {
     "check": "node scripts/build.js",
     "build": "node scripts/build.js && node scripts/build-public.js"
   }
   ```
3. In `vercel.json`, add:
   ```json
   "outputDirectory": "dist"
   ```
   The existing `/schedula/:path*` rewrite and redirects keep working because `dist/` has the same layout.
4. Add `dist/` to `.gitignore`.
5. In the Vercel dashboard, check that Project Settings → Build & Output doesn't override the build command or output directory, and that Root Directory is the repo root.
6. `admin/` stays in the deploy because the admin UI is served from there. The API side is protected by `adminNetworkGuard` and role checks, and the admin CSP header from Phase 2 still applies.
7. Optional belt-and-braces: a `.vercelignore` listing `backend/`, `docs/`, `schedulaml/`, `session-files/`, `scripts/`, `.github/`, `neon.ts`, `Dockerfile`, `docker-compose.yml`, `render.yaml`. Only add it if you confirm `npm run build` doesn't need those paths in the upload.

### 8.3 Verification
After the next production deploy:
- `curl -I https://<your-site>/schedula/backend/db-server.js`, `/schedula/docs/ARCHITECTURE.md`, `/schedula/neon.ts`, `/schedula/schedulaml/` all return 404.
- Landing page, login, signup, builder, plotter, teams, profile, and admin all load, with no 404s for CSS, JS, fonts, or images in DevTools.
- The GitHub repo still contains `docs/`, `backend/`, `schedulaml/`, and everything else.

---

## Appendix A: Avoiding Third-Party IP Leaks

**Why it matters:** whenever a visitor's browser fetches a resource from another company's server, that server receives the visitor's IP address (plus user-agent and Referer). Courts and regulators have treated IP addresses as personal data, which is the basis of the Google Fonts complaints.

### A.1 Rules of thumb
1. **Everything the browser loads comes from your own origin.** Fonts, scripts, styles, icons, images, and ML models are all self-hosted or bundled.
2. **Prefer server-to-server calls over browser-to-third-party calls.** If a third party's API is needed, call it from your backend (Render), not from the page. The third party then sees your server's IP, not the user's.
3. **Route API traffic through your own domain.** Your `vercel.json` rewrite of `/api/*` to Render already does this: browsers only talk to Vercel.
4. **Enforce with CSP.** `default-src 'self'` plus `connect-src 'self'` turns any accidental third-party request into a blocked, visible error.
5. **No hotlinked user content.** Don't render user-supplied image URLs (avatars, backgrounds). The `avatar_url` column was dropped in migration 017, so keep it that way. If you ever add avatars, upload and serve them from your own storage.
6. **Strip the Referer on outbound links:** `<a href="..." rel="noopener noreferrer">`. You currently have no `target="_blank"` links; keep it that way or use `rel`. Combine with `Referrer-Policy`.
7. **No embeds** (YouTube, Google Maps, social widgets, reCAPTCHA, Calendly). If needed, use click-to-load placeholders (user clicks, then the embed loads) or privacy-friendly self-hosted alternatives.
8. **Check CSS `url()` and `@import`, SVG `<image href>`, `<link rel=preconnect|dns-prefetch>`, favicon links, and `<meta>` OpenGraph images.** Only the last (OG images) doesn't leak visitor IPs; the others do.
9. **Dynamic imports:** search for `import("https://`, `fetch("https://`, and `new Worker("https://`. The CI guard in Phase 6 catches these.

### A.2 Per-dependency approach
| Need | Don't | Do |
|---|---|---|
| Fonts | Google Fonts, Adobe Fonts, Bunny CDN link tags | Fontsource npm package, woff2 files in your repo |
| JS libraries | cdnjs, jsDelivr, unpkg, esm.sh `<script>`/`import` | `npm i`, copy to `frontend/vendor/` or bundle with esbuild/Vite |
| Icons | Font Awesome CDN, icon-font kits | Inline SVG (you already use this in the footer and password toggles) |
| ML/NLP models | Fetch from a CDN at runtime | Ship in repo or serve from your own static path |
| Analytics | GA, Hotjar, Clarity, Vercel Analytics | None, or self-hosted cookieless aggregate counts |
| Error tracking | Sentry SaaS in the browser | Log server-side only (you already have `logger`); optional `window.onerror` POST to your own `/api` |
| CAPTCHA | Google reCAPTCHA | Your existing rate limits and PIN verification; if needed, a self-hosted challenge |
| Email | Browser-side email SDK | Server-side `nodemailer` (what you have). The browser never contacts the mail provider. |
| Canva export (planned) | Calling Canva's API from the browser | Call Canva only from the backend; return the result to the browser |
| Maps/embeds | Google Maps iframe | Static image stored in repo, or link out with `rel="noopener noreferrer"` |

### A.3 Unavoidable processors (disclose, don't hide)
You can't avoid these, so list them in the Privacy Policy (Phase 5):
- **Vercel** sees visitor IPs (it serves the site).
- **Render** sees IPs forwarded on API requests and stores request logs. Check Render's log retention.
- **Neon** receives data from the backend only, not from browsers.
- **SMTP provider** receives recipient emails.
- **Google Forms** (SchedulaML survey) is a third-party collector. Disclose it in the consent form.

Consider also: Vercel and Render keep their own request logs outside your 180-day policy, so check their retention settings and mention that in the policy. Your Express `logger` currently writes only method and path, which is good. The `audit_log` / `admin_audit_log` and the new `api_access_log` hold `ip` and `user_agent` for 180 days (Phase 7).

### A.4 How to test for leaks
1. Open each page in Chrome with DevTools, Network tab, check "Disable cache", hard-reload, then use the filter `-domain:yourdomain.com` (or sort by Domain). Anything listed is a leak.
2. Repeat after logging in, on pages with dynamic features (Plotter export, Quick Add, Excel import/export, Smart Schedule, Teams, Profile, Admin).
3. Run an automated crawl: a short Playwright script that visits each page and records every request host, then fails if any host isn't your origin.
   ```js
   page.on('request', r => { const h = new URL(r.url()).host; if (h !== OWN_HOST) leaks.add(h); });
   ```
4. Use a headless "no third-party" CSP in Report-Only mode for a few days in production, with a `report-uri` pointing to your own endpoint (no external reporting service), to catch anything missed.
5. Repeat the check before every release, and automate it in CI (Phase 6).

---

## Appendix B: File Change Checklist

| File | Change |
|---|---|
| `frontend/css/landing.css` | Remove Google Fonts `@import` |
| `frontend/css/background.css` | Remove Google Fonts `@import` |
| `frontend/css/theme.css` | Add `@font-face` for Bricolage Grotesque |
| `frontend/css/profile.css` | Remove unused "Plus Jakarta Sans" fallback |
| `frontend/fonts/` (new) | woff2 files and OFL license |
| `frontend/vendor/` (new) | html2canvas, exceljs, wink-nlp (+ model), README |
| `pages/plotter.html` | Local html2canvas path |
| `frontend/scripts/scheduleExcel.js` | Local exceljs path |
| `frontend/scripts/quickAddParser.js` | Local wink-nlp and model paths |
| `docs/schemas/diagrams/*` | Self-host fonts or exclude from deploy |
| `vercel.json` | Public CSP, Permissions-Policy, remove Google hosts from admin CSP |
| `backend/db-server.js` | Remove Google hosts from `adminPageHelmet` |
| `pages/signup.html` | 18+ checkbox |
| `frontend/scripts/auth.js` | Gate the button on both checkboxes; send `ageConfirmed` |
| `backend/routes/auth.js` | Validate `ageConfirmed` |
| `backend/services/authService.js` | Persist `age_attested_at`, `terms_version` |
| `backend/sql/migrations/0XX_age_attestation.*.sql` (new) | Add columns |
| `frontend/scripts/footer.js` | Update Terms and Privacy text |
| `.github/workflows/no-third-party.yml` (new) | CI guard |
| `scripts/allowed-hosts.txt` (new) | Host allowlist (empty) |
| `README.md` / `CONTRIBUTING.md` | No-tracking team rule |
| `backend/config/adminRetention.js` | `auditDays` default 365 → 180 |
| `render.yaml` | Add `ADMIN_AUDIT_RETENTION_DAYS: "180"` |
| `docs/admin/README.md` | Update retention text |
| `backend/sql/migrations/0XX_api_access_log.*.sql` (new) | `api_access_log` table |
| `backend/middleware/accessLog.js` (new) | Buffered API access logging |
| `backend/middleware/metrics.js` | Export `normalizeRoute` for reuse |
| `backend/services/retentionService.js` | Prune `api_access_log` too |
| `backend/routes/admin.js` | `GET /api/admin/access-log` |
| `admin/index.html`, `admin/admin.js`, `admin/api.js` | "API access" tab |
| `scripts/build-public.js` (new) | Whitelist copy into `dist/` |
| `package.json` | `check` and `build` scripts |
| `vercel.json` | `outputDirectory: "dist"` |
| `.gitignore` | Add `dist/` |

---

## Appendix C: Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Minimum age | **18+**, self-attested at signup, stored as `age_attested_at` (Phase 3) |
| 2 | Audit-log IP/user-agent retention | **180 days**, applied to `admin_audit_log`, the new `api_access_log`, and the admin view; API calls are logged without bodies, query strings, or tokens (Phase 7) |
| 3 | DLSU-D / instructor privacy review or NPC registration | **None required** per your confirmation; deployment is for security purposes. The privacy notice, access control, and retention limits in this plan apply regardless of school requirements. |
| 4 | `docs/` in production | **Excluded** from the Vercel deploy along with other unrelated files, **kept on GitHub** (Phase 8) |

### Remaining items to confirm
- Whether any of the Vercel, Render, or Neon dashboard settings (analytics, log retention, build and output overrides) differ from what the repo implies.
- Final policy wording, reviewed by your adviser or DPO.
