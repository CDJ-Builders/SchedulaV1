# Schedula Todo

## Sprint 9 — Deployment

- [x] P0: add Docker, Compose, Vercel, Render, CI, and database configuration drafts.
- [x] A1–A7: centralize database config, add startup retries and production checks, health route and CORS policy, update stale tests, and remove the frontend hosting placeholder.
- [x] B1–B2: add the public SchedulaML liveness route and deployed API-key requirement.
- [x] C1: `docker compose config` succeeds with placeholder local credentials.
- [ ] C2–C5: build and run the local Docker stack, database tools, and UI acceptance checks.
- [x] D1: Neon project and production branch provisioned; Postgres and private `uploads` Object Storage configured.
- [x] D2: verify Neon Postgres and Object Storage connectivity with `npm run verify:neon` from `backend/`.
- [ ] D3: apply the reviewed production schema through the approved migration process, then verify required tables and indexes. The API currently logs `relation "admin_job_runs" does not exist` during its initial retention job; do not treat the health endpoint alone as proof that the schema is ready.
- [ ] D4: create and verify the initial production admin after the schema is ready (manual; use a unique strong password).
- [ ] E: enter the required API and SchedulaML environment variables in Render, deploy both services, and verify their health checks (manual).
- [ ] F: configure Vercel, `ADMIN_ORIGIN`, and proxy hop calibration; verify browser-to-API requests (manual).
- [x] G1–G3: document local setup, deployment steps, and environment variables.
- [ ] H: run live URL smoke tests after provider setup, including login, database-backed API actions, avatar upload/read/delete, and SchedulaML calls.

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

The API's Neon Object Storage avatar integration also needs these Render variables (Neon CLI provides their values locally; never copy them into source control):

```dotenv
AWS_ACCESS_KEY_ID=<Neon object storage access key>
AWS_SECRET_ACCESS_KEY=<Neon object storage secret key>
AWS_ENDPOINT_URL_S3=<Neon S3-compatible endpoint>
AWS_REGION=<Neon service region>
NEON_OBJECT_STORAGE_BUCKET=uploads
```

Do not put either database URL or the AWS keys in `VITE_*` variables or browser code. The frontend talks to the backend; the backend owns these secrets.

## Clean Up Code

- [x] Add a local HTML asset checker and remove verified unused backend exports.
- [x] Consolidate backend informational logging and add the down migration for shared schedule visibility.
- [x] Add shared architecture and contributor guidance; update the setup instructions and documentation cross-links.
- [ ] Finish frontend API and UI helper consolidation, selector audit, and the remaining documentation and comment cleanup.

## Individual Tasks
### Jian


### Adrian


### Samuel
