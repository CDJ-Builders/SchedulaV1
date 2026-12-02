ALTER TABLE groups
  ADD COLUMN IF NOT EXISTS team_block_color TEXT NOT NULL DEFAULT '#e97b73'
    CHECK (team_block_color IN ('#e97b73','#f2a65a','#f4ce5e','#8fbf72','#55a987','#55b8b0','#5ca7d1','#668bd4','#8678cf','#a47ac4','#cf78aa','#d9778b','#8d9ba8','#9b8069','#6f8292','#526174'));

ALTER TABLE memberships
  ADD COLUMN IF NOT EXISTS block_color TEXT NOT NULL DEFAULT '#e97b73'
    CHECK (block_color IN ('#e97b73','#f2a65a','#f4ce5e','#8fbf72','#55a987','#55b8b0','#5ca7d1','#668bd4','#8678cf','#a47ac4','#cf78aa','#d9778b','#8d9ba8','#9b8069','#6f8292','#526174'));
