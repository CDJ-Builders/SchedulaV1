-- Repair installations where migration 013 is recorded but its job-claim
-- table is missing. IF NOT EXISTS keeps this safe on correctly migrated DBs.
CREATE TABLE IF NOT EXISTS admin_job_runs (
  job_name TEXT PRIMARY KEY,
  last_run_at TIMESTAMPTZ NOT NULL
);
