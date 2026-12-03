CREATE TABLE reviews (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  content TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT reviews_content_length CHECK (char_length(btrim(content)) BETWEEN 1 AND 600),
  CONSTRAINT reviews_status_valid CHECK (status IN ('pending', 'approved', 'rejected'))
);

CREATE INDEX idx_reviews_created_at ON reviews (created_at DESC);
CREATE INDEX idx_reviews_user_id ON reviews (user_id);
