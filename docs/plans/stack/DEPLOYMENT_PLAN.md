# Schedula Local and Production Deployment

This guide describes the supported local workflows and the current hosted layout. Keep provider credentials in local ignored env files or provider secret settings; never commit populated secrets.

## Deployment layout

| Component | Local | Production |
| --- | --- | --- |
| Frontend and admin console | Static files served from the repository root | Vercel static deployment |
| API | Docker Compose or Node.js | Render Docker web service (`schedula-api`) |
| SchedulaML | Docker Compose or Python 3.15 | Render Docker web service (`schedula-ml`) |
| PostgreSQL | Compose PostgreSQL 16, or a developer-managed local database | Neon PostgreSQL |

The Render Blueprint is `render.yaml`, the local stack is `docker-compose.yml`, Vercel routing and response headers are in `vercel.json`, and the API and ML container definitions are `Dockerfile` and `schedulaml/Dockerfile`. The API liveness route is `/api/healthz`; SchedulaML liveness is `/healthz`. These checks establish that each process is responding; they do not prove that database migrations or all dependencies are ready.

## Local development with Docker Compose

Prerequisites: Docker Desktop with Compose. From the repository root, create an ignored `.env` file and add the variables listed below, using unique local-only values for the secrets. Compose requires `POSTGRES_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, and `SCHEDULAML_API_KEY`.

```powershell
docker compose config
docker compose up -d --build
docker compose --profile tools run --rm db-setup
```

`db-setup` is for the first run against an empty database only; it refuses to run if application tables exist. For a later schema update, rebuild the images if needed and run:

```powershell
docker compose --profile tools run --rm db-migrate
```

The API and its static frontend routes are published at `http://localhost:3001` by default (override with `API_HOST_PORT`); Postgres is on `localhost:5433` by default (override with `POSTGRES_HOST_PORT`). The ML service is private to the Compose network. Open `http://localhost:3001`. For stopping the stack use `docker compose down`; `docker compose down -v` also deletes the local database volume and all its data.

### Compose variables

Set these in `.env` at the repository root:

| Variable | Local use |
| --- | --- |
| `POSTGRES_PASSWORD` | Required password for the local Postgres container. |
| `POSTGRES_USER`, `POSTGRES_DB` | Optional local database identity; defaults are `schedula`. |
| `POSTGRES_HOST_PORT`, `API_HOST_PORT` | Optional host port overrides; defaults are 5433 and 3001. |
| `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY` | Required local app secrets. Use independent random values. |
| `SCHEDULAML_API_KEY` | Required shared key passed to both app services. |
| `SMART_SCHEDULE_ENABLED` | Optional; defaults to `true` in Compose. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `FROM_EMAIL` | Optional mail service configuration; email flows need valid SMTP settings. |

Generate suitable random hex secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. The Compose stack points the API at the internal ML hostname and disables DB TLS for its local Postgres container.

## Local development without Docker

Prerequisites: Node.js 26, PostgreSQL 15+, Python 3.15 for SchedulaML, and a static file server. The API supports Node.js 26; SchedulaML pins Python 3.15 and its tested inference dependencies. Create `backend/.env` with local `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, and development secrets. The backend loads `backend/.env` and then the repository-root `.env.local`; populated values in the backend file take precedence. Use the same `SCHEDULAML_API_KEY` for API and ML if enabling authenticated local calls. Do not point local setup/reset commands at a shared or production database.

Set up an empty local database and start the API:

```powershell
cd backend
npm ci
npm run db:setup
npm run db:migrate
npm start
```

In separate PowerShell windows, start SchedulaML and a frontend static server:

```powershell
cd schedulaml
py -3.15 -m venv .venv315
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

```powershell
python -m http.server 8080
```

Open `http://localhost:8080`. The API defaults to port 3000 and SchedulaML to 8001. Configure `SCHEDULAML_URL` and `SCHEDULAML_API_KEY` consistently when using different ports or authentication. For additional ML runtime details see [SchedulaML README](../../schedulaml/README.md).

To create the first local super admin, run `npm run admin:create -- admin@example.com` from `backend/`; enter its password at the prompt. The command requires an initialized schema. `npm run db:reset` is destructive and is guarded to localhost only; it deletes and recreates the local `public` schema.

## Production deployment

Production uses Neon (PostgreSQL), Render (API and SchedulaML), and Vercel (static frontend). The checked-in Render Blueprint places both Render services in Singapore. Confirm provider regions and service names in the provider consoles before exposing production traffic.

### 1. Provision and initialize Neon

Create the production database and retain its **pooled** and **direct** connection strings as secrets. The running API needs the pooled URL (hostname includes `-pooler`); setup and migration commands need the direct URL. Keep TLS enabled. Do not put either URL in browser or `VITE_*` configuration.

For a new, empty production database, initialize the schema using the direct URL from `backend/`:

```powershell
$env:DATABASE_URL = '<Neon direct connection string>'
npm run db:setup
npm run db:migrate
npm run verify:neon
```

`db:setup` refuses to run when application tables already exist. It installs the squashed schema baseline; `db:migrate` applies migrations after that baseline. For existing databases, do not run fresh setup: run `db:migrate` using the direct URL after reviewing pending migrations. For a schema change, create and validate a Neon branch from production first, then run `db:migrate` on the branch and exercise the application before applying to production. Never run `db:reset` against Neon.

Confirm the expected latest migration ledger entries before creating the admin or deploying code that depends on them:

```sql
SELECT version, name, applied_at
FROM schema_migrations
ORDER BY version DESC
LIMIT 5;
```

The repository currently includes migrations through 017. Compare the ledger against the current migration files; do not assume an HTTP liveness check proves schema readiness. The schema uses PostgreSQL extensions including `pgcrypto`, `citext`, and `btree_gist`; confirm the database role/provider supports them.

### 2. Configure and deploy SchedulaML on Render

Create the Render Blueprint from `render.yaml` or create its two Docker web services from that file. Enter the `sync: false` variables in Render's secret settings. Generate a strong `SCHEDULAML_API_KEY` and set the exact same value on `schedula-ml` and `schedula-api`. Deploy `schedula-ml` first, then copy its public service URL for the API configuration. The free Render services use public networking between services, so the API key is required to protect ML requests. Verify `https://<schedula-ml-host>/healthz` responds successfully.

### 3. Configure and deploy the API

Set the following in the `schedula-api` Render environment. `render.yaml` supplies several defaults and generated signing keys; fill all `sync: false` entries.

| Variable | Production value |
| --- | --- |
| `NODE_ENV` | `production` (Blueprint default). |
| `DATABASE_URL` | Neon pooled connection string for normal API traffic. |
| `DB_SSL` | `true` (Blueprint default); keep certificate verification enabled. |
| `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY` | Independent high-entropy secrets; Blueprint generates values. |
| `SCHEDULAML_URL` | Public HTTPS URL for `schedula-ml`. |
| `SCHEDULAML_API_KEY` | Same secret configured on `schedula-ml`. |
| `ADMIN_ORIGIN` | Exact Vercel production origin, e.g. `https://schedula.example`. |
| `TRUST_PROXY` | Blueprint defaults to `2`; verify the effective client IP from Render logs before relying on IP rate limits or allowlists. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `FROM_EMAIL` | Working transactional email provider settings; required for email verification and password resets. Render Free blocks SMTP ports 25, 465, and 587; use a provider supported on port 2525 or a paid Render instance. |

Deploy the API and verify `https://<schedula-api-host>/api/healthz`. The API liveness route does not query Postgres. Check the admin health/diagnostics view and exercise a database-backed API operation to verify DB connectivity and schema. No migration runs automatically during API startup.

### 4. Create the first production admin

Only after confirming the production migration ledger and connectivity, run the command against Neon from a secure operator terminal. Use the direct connection string and enter it only into the current process environment; do not save it in a file or shell history.

```powershell
cd backend
$env:DATABASE_URL = '<Neon direct connection string>'
npm run admin:create -- admin@example.com
Remove-Item Env:DATABASE_URL
```

The command prompts for a password, requires at least 12 characters, and only creates the first super admin. Use a unique strong password and store it in the approved password manager. Do not use `ADMIN_BOOTSTRAP_PASSWORD` as a persistent hosting variable.

### 5. Deploy the frontend on Vercel

Import the repository into Vercel with Framework Preset `Other`, no build command, and the repository root as the output directory. `vercel.json` rewrites `/api/*` to the configured Render API host and applies response security headers. Confirm the rewrite destination matches the actual `schedula-api` URL before deployment; update the checked-in destination when the service hostname changes. After deployment, set `ADMIN_ORIGIN` on Render to the exact Vercel production origin and redeploy the API so the admin origin policy is current. No database credentials belong in Vercel.

### 6. Verify the complete production path

After all three deployments, check both liveness routes, then use the production frontend to verify:

1. Static frontend and admin console load over HTTPS.
2. `/api/healthz` works through the Vercel `/api` rewrite.
3. Login succeeds and the session refreshes as expected.
4. A database-backed operation reads and writes successfully.
5. Smart Schedule reaches SchedulaML and returns a recommendation.
6. Email verification/password reset works if SMTP is configured.
7. Render logs show the expected client IP and no startup, DB, migration, CORS, or ML authentication errors.

Record results and remaining provider-specific setup in the release notes/TODO.

## Environment and migration rules

- Never commit `.env`, `.env.local`, database URLs, API keys, or production secrets.
- Use the Neon pooled connection string for API runtime and direct connection string for setup/migrations/admin operations.
- Apply schema migrations as an explicit deployment step before rolling out code that depends on them. Do not edit an applied numbered migration; add a new up/down migration and regenerate `backend/sql/1setup.sql` with `npm run db:build-setup` when the fresh baseline changes.
- Set `DB_SSL=true` for Neon and leave TLS certificate verification enabled.
- `ADMIN_BOOTSTRAP_PASSWORD` is a one-off script override only; never retain it in Render settings.
- Optional API settings include `API_RATE_LIMIT`, `CORS_ORIGINS`, `SCHEDULAML_TIMEOUT_MS`, `SCHEDULAML_SCORER`, `SCHEDULAML_ARTIFACT_VERSION`, `ADMIN_API_ORIGIN`, `ADMIN_IP_ALLOWLIST`, and `SERVE_STATIC`. Review `backend/config/env.js` and the relevant service code before changing defaults.
- `DATABASE_URL` takes precedence over legacy `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` settings.
