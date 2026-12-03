CREATE TABLE api_access_log (
  id BIGSERIAL PRIMARY KEY,
  request_id UUID,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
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
