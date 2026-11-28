# Schedula Todo

## Sprint 9 — Deployment

- [x] P0: add Docker, Compose, Vercel, Render, CI, and database configuration drafts.
- [x] A1–A7: centralize database config, add startup retries and production checks, health route and CORS policy, update stale tests, and remove the frontend hosting placeholder.
- [x] B1–B2: add the public SchedulaML liveness route and deployed API-key requirement.
- [x] C1: `docker compose config` succeeds with placeholder local credentials.
- [x] C2–C5: build and test the local Docker stack, database tools, and UI acceptance checks (completed locally).
- [x] D1: Neon project and production branch provisioned for Postgres.
- [x] D2: verify Neon Postgres connectivity with `npm run verify:neon` from `backend/`.
- [x] D3: production Neon schema initialized and migrations applied (user reports completion). Confirm the migration ledger contains 016 and 017 before bootstrapping the admin; do not treat the health endpoint alone as proof that the schema is ready.
- [ ] D4: create and verify the initial production admin after the schema is ready (manual; use a unique strong password).
- [ ] E: enter the required API and SchedulaML environment variables in Render, deploy both services, and verify their health checks (manual).
- [ ] F: configure Vercel, `ADMIN_ORIGIN`, and proxy hop calibration; verify browser-to-API requests (manual).
- [x] G1–G3: document local setup, deployment steps, and environment variables.
- [ ] H: run live URL smoke tests after provider setup, including login, database-backed API actions, and SchedulaML calls.

### Neon database deployment and connection variables

The app uses the existing `pg` driver and reads `DATABASE_URL` from the environment. Use Neon's **pooled** connection string for normal API traffic (`-pooler` in the hostname). Keep the direct/unpooled URL for approved schema migration or administrative workflows only. Neon CLI supplies these values to the repository-root `.env.local`. For local API development, the backend also loads `backend/.env`; copy `backend/.env.example` to that path and populate it, or leave that file absent and use the root `.env.local`. If both exist, populated values in `backend/.env` take precedence. For deployment, copy the required values to Render's secret environment settings. Never commit populated values.

Example shape only (replace every placeholder using the Neon dashboard or CLI; do not use these literal values):

```dotenv
NODE_ENV=production
DATABASE_URL=postgresql://<user>:<password>@<endpoint>-pooler.<region>.aws.neon.tech/<database>?sslmode=require
# Keep for approved direct-connection migration/admin workflows; do not use for normal API traffic.
DATABASE_URL_UNPOOLED=postgresql://<user>:<password>@<endpoint>.<region>.aws.neon.tech/<database>?sslmode=require
DB_SSL=true
```

`DATABASE_URL` is the required database connection variable. `DB_SSL=true` is already set in the Render Blueprint and forces TLS; certificate verification remains enabled by default. Do not set `DB_SSL_REJECT_UNAUTHORIZED=false` in production. The older `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` variables are an alternative for non-Neon/manual local setups; when `DATABASE_URL` is present, it takes precedence.

Do not put the database URL in `VITE_*` variables or browser code. The frontend talks to the backend; the backend owns database credentials.

### Apply migrations to Neon (Windows PowerShell)

Run this only after local Docker and UI checks pass. Test on a Neon branch created from the production branch first, then repeat against production during a maintenance window. The migration runner uses the direct (unpooled) connection; its hostname must not contain `-pooler`. Keep the app's normal `DATABASE_URL` pooled.

1. In Neon, create a temporary branch from `production` for the migration rehearsal. Copy its direct connection string. Confirm the project and branch in Neon Console before using any connection string. Consider taking a restore point before changing production.
2. From the repository root, paste the direct URL at the secure prompt below. It is held only in the current PowerShell process and isn't written into `.env` files or command history:

   ```powershell
   $secure = Read-Host "Neon direct DATABASE_URL" -AsSecureString
   $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
   try {
     $env:DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
   } finally {
     [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
   }
   Push-Location backend
   ```

3. Check connectivity, then apply every pending migration in numeric order. `db:migrate` takes a database advisory lock, applies each migration transactionally, records checksums, and skips already-applied migrations:

   ```powershell
   npm run verify:neon
   npm run db:migrate
   npm run verify:neon
   ```

   Expect `Postgres: SELECT 1 succeeded.` from each verification and log lines like `Applied 016 016_restore_admin_job_runs.up.sql` / `Applied 017 017_remove_legacy_profile_field.up.sql` when those versions were pending. If they were already applied, the runner skips them.

4. If `db:migrate` says the database has no migration history and no application tables, stop: this project’s runner requires a fresh database to be initialized first. Confirm this is the intended empty branch, then run `npm run db:setup` from `backend/`. This guarded command refuses to run when application tables already exist and installs the squashed fresh schema through migration 015. Then rerun `npm run db:migrate` to apply pending migrations 016 and 017. Never run fresh setup on a database with existing application tables or data.
5. Review the output for errors. In Neon's SQL Editor, confirm the ledger includes versions `016` and `017`:

   ```sql
   SELECT version, name, applied_at
   FROM schema_migrations
   WHERE version IN ('016', '017')
   ORDER BY version;
   ```

   Then check the app's health and database-backed features against the branch. Only after the rehearsal succeeds, repeat steps 2–5 with the production branch's direct URL.
6. Return to the repo root and clear the temporary URL from the shell:

   ```powershell
   Pop-Location
   Remove-Item Env:DATABASE_URL
   ```

   Keep the backend deployment's pooled `DATABASE_URL` unchanged. Do not commit a direct URL or paste it into logs/issues.

## Clean Up Code

- [x] Add a local HTML asset checker and remove verified unused backend exports.
- [x] Consolidate backend informational logging and add the down migration for shared schedule visibility.
- [x] Add shared architecture and contributor guidance; update the setup instructions and documentation cross-links.
- [ ] Finish frontend API and UI helper consolidation, selector audit, and the remaining documentation and comment cleanup.

## Individual Tasks
### Jian


### Adrian


### Samuel
