const { pool } = require('../config/database');
const WEEKDAYS = new Set(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BLOCK_OVERRIDE_KEYS = new Set([
  'color', 'fontColor', 'gradient', 'fontGradient', 'fontFamily', 'title', 'description', 'notes'
]);
const BLOCK_FONT_FAMILIES = new Set(['system', 'arial', 'georgia', 'verdana', 'trebuchet']);

function normalizeBlockOverrides(overrides) {
  if (overrides === undefined || overrides === null) return {};
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw configurationError('block overrides must be an object');
  }
  const normalized = {};
  for (const [key, value] of Object.entries(overrides)) {
    if (!BLOCK_OVERRIDE_KEYS.has(key)) throw configurationError(`Unsupported block override: ${key}`);
    if (key === 'color' || key === 'fontColor') {
      if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) throw configurationError(`${key} must be a six-digit hex color`);
      normalized[key] = value.toLowerCase();
    } else if (key === 'gradient' || key === 'fontGradient') {
      if (typeof value !== 'boolean') throw configurationError(`${key} must be a boolean`);
      normalized[key] = value;
    } else if (key === 'fontFamily') {
      if (typeof value !== 'string' || !BLOCK_FONT_FAMILIES.has(value)) {
        throw configurationError('fontFamily must be a supported block font');
      }
      normalized[key] = value;
    } else {
      const limit = key === 'title' ? 120 : 240;
      if (typeof value !== 'string' || value.length > limit) throw configurationError(`${key} must be a string of ${limit} characters or fewer`);
      normalized[key] = value;
    }
  }
  return normalized;
}

function configurationError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function normalizeTeamEvent(teamEvent) {
  if (teamEvent === undefined || teamEvent === null) return null;
  if (!teamEvent || typeof teamEvent !== 'object' || Array.isArray(teamEvent)
    || teamEvent.type !== 'commitment'
    || typeof teamEvent.team_id !== 'string' || !UUID_PATTERN.test(teamEvent.team_id)
    || (teamEvent.proposal_id !== undefined && teamEvent.proposal_id !== null
      && (typeof teamEvent.proposal_id !== 'string' || !UUID_PATTERN.test(teamEvent.proposal_id)))
    || (teamEvent.team_name !== undefined && (typeof teamEvent.team_name !== 'string' || teamEvent.team_name.length > 120))) {
    throw configurationError('team_event must identify a valid team commitment');
  }
  return {
    type: 'commitment',
    team_id: teamEvent.team_id,
    ...(teamEvent.proposal_id ? { proposal_id: teamEvent.proposal_id } : {}),
    ...(teamEvent.team_name ? { team_name: teamEvent.team_name } : {})
  };
}

/** Validate and normalize a persisted weekly schedule configuration. @param {Array<object>} configuration @returns {Array<object>} @throws {Error} */
function normalizeConfiguration(configuration) {
  if (!Array.isArray(configuration) || !configuration.length) {
    throw configurationError('configuration must contain at least one weekly block');
  }
  return configuration.map((block) => {
    const title = typeof block?.title === 'string' ? block.title.trim() : '';
    const description = typeof block?.description === 'string' ? block.description.trim() : '';
    const notes = block?.notes === undefined ? '' : block.notes;
    if (typeof notes !== 'string' || notes.length > 240) throw configurationError('notes must be a string of 240 characters or fewer');
    const weekdays = Array.isArray(block?.weekdays)
      ? [...new Set(block.weekdays.filter(day => WEEKDAYS.has(day)))]
      : [];
    const startTime = typeof block?.start_time === 'string' ? block.start_time : '';
    const endTime = typeof block?.end_time === 'string' ? block.end_time : '';
    const modality = typeof block?.modality === 'string' ? block.modality : 'onsite';
    const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    if (!title || title.length > 120 || description.length > 240 || weekdays.length !== 1 || !validTime.test(startTime) || !validTime.test(endTime)) {
      throw configurationError('Each weekly block requires title, weekdays, start_time, and end_time');
    }
    if (!['onsite', 'online'].includes(modality)) {
      throw configurationError("modality must be 'onsite' or 'online'");
    }
    if (endTime <= startTime) throw configurationError('end_time must be later than start_time');
    const blockId = typeof block.id === 'string' && /^[\w-]{1,80}$/.test(block.id) ? block.id : null;
    if (block.id !== undefined && blockId === null) throw configurationError('block id is invalid');
    const overrides = normalizeBlockOverrides(block.overrides);
    const teamEvent = normalizeTeamEvent(block.team_event);
    return {
      ...(blockId ? { id: blockId } : {}),
      title,
      description,
      ...(notes ? { notes } : {}),
      weekdays,
      start_time: startTime,
      end_time: endTime,
      modality,
      ...(Object.keys(overrides).length ? { overrides } : {}),
      ...(teamEvent ? { team_event: teamEvent } : {})
    };
  });
}

const EVENT_COLUMNS = `
  e.id,
  e.schedule_id,
  e.owner_user_id,
  e.title,
  e.start_at,
  e.end_at,
  e.timezone,
  e.description,
  e.modality,
  e.color,
  e.priority,
  e.status,
  e.recurrence_rule,
  e.reminder_offset_minutes,
  e.notes
`;

const RETURNING_EVENT_COLUMNS = `
  id,
  schedule_id,
  owner_user_id,
  title,
  start_at,
  end_at,
  timezone,
  description,
  modality,
  color,
  priority,
  status,
  recurrence_rule,
  reminder_offset_minutes,
  notes
`;

function getEventInput(input) {
  return {
    title: typeof input.title === 'string' ? input.title.trim() : '',
    start_at: input.start_at,
    end_at: input.end_at,
    timezone: input.timezone || 'UTC',
    description: input.description ?? null,
    modality: input.modality ?? null,
    color: input.color ?? null,
    priority: input.priority ?? null,
    status: input.status ?? null,
    recurrence_rule: input.recurrence_rule ?? null,
    reminder_offset_minutes: input.reminder_offset_minutes ?? null,
    notes: input.notes ?? null
  };
}

function validateEvent(event) {
  if (!event.title || !event.start_at || !event.end_at) {
    const error = new Error('title, start_at, and end_at are required');
    error.status = 400;
    throw error;
  }
  if (new Date(event.end_at) <= new Date(event.start_at)) {
    const error = new Error('end_at must be later than start_at');
    error.status = 400;
    throw error;
  }
}

/** List schedules owned by a user. @param {string} userId @param {{ view?: 'full' | 'weekly' | 'summary' }} [options] @returns {Promise<Array<object>>} @throws {Error} */
async function listSchedules(userId, { view = 'full' } = {}) {
  if (view === 'summary') {
    const result = await pool.query(
      `SELECT id, owner_user_id, group_id, title, timezone, color, created_at, updated_at
         FROM schedules
        WHERE owner_user_id = $1 AND deleted_at IS NULL
        ORDER BY updated_at DESC`,
      [userId]
    );
    return result.rows;
  }

  if (view === 'weekly') {
    const result = await pool.query(
      `SELECT s.id, s.owner_user_id, s.group_id, s.title, s.timezone, s.color,
              COALESCE(sc.context, '[]'::jsonb) AS configuration,
              s.created_at, s.updated_at
         FROM schedules s
         LEFT JOIN schedule_context sc
                ON sc.schedule_id = s.id AND sc.deleted_at IS NULL
        WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL
        ORDER BY s.updated_at DESC`,
      [userId]
    );
    return result.rows;
  }

  const result = await pool.query(
    `SELECT s.id, s.owner_user_id, s.group_id, s.title, s.timezone, s.color,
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
      ORDER BY s.updated_at DESC`,
    [userId]
  );
  return result.rows;
}

/** Create a schedule for a user. @param {string} userId @param {object} input @returns {Promise<object>} @throws {Error} */
async function createSchedule(userId, input) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    const error = new Error('title is required');
    error.status = 400;
    throw error;
  }

  const result = await pool.query(
    `INSERT INTO schedules (owner_user_id, group_id, title, timezone, color)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, owner_user_id, group_id, title, timezone, color, created_at, updated_at`,
    [userId, input.group_id || null, title, input.timezone || 'UTC', input.color || null]
  );
  return result.rows[0];
}

/** Update a schedule owned by a user. @param {string} userId @param {string} scheduleId @param {object} input @returns {Promise<object>} @throws {Error} */
async function updateSchedule(userId, scheduleId, input) {
  const configuration = Object.prototype.hasOwnProperty.call(input, 'configuration')
    ? normalizeConfiguration(input.configuration)
    : null;
  const result = await pool.query(
    `UPDATE schedules
        SET title = COALESCE($1, title),
            group_id = COALESCE($2, group_id),
            timezone = COALESCE($3, timezone),
            color = COALESCE($4, color)
      WHERE id = $5 AND owner_user_id = $6 AND deleted_at IS NULL
      RETURNING id, owner_user_id, group_id, title, timezone, color, created_at, updated_at`,
    [input.title || null, input.group_id || null, input.timezone || null, input.color || null, scheduleId, userId]
  );
  if (!result.rows.length) {
    const error = new Error('Schedule not found');
    error.status = 404;
    throw error;
  }
  if (configuration) {
    await pool.query(
      `INSERT INTO schedule_context (schedule_id, context)
       VALUES ($1, $2::jsonb)
       ON CONFLICT (schedule_id)
       DO UPDATE SET context = EXCLUDED.context,
                     updated_at = CURRENT_TIMESTAMP,
                     deleted_at = NULL`,
      [scheduleId, JSON.stringify(configuration)]
    );
  }
  return result.rows[0];
}

/** Soft-delete a schedule owned by a user. @param {string} userId @param {string} scheduleId @returns {Promise<void>} @throws {Error} */
async function deleteSchedule(userId, scheduleId) {
  const result = await pool.query(
    `UPDATE schedules SET deleted_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND owner_user_id = $2 AND deleted_at IS NULL
      RETURNING id`,
    [scheduleId, userId]
  );
  if (!result.rows.length) {
    const error = new Error('Schedule not found');
    error.status = 404;
    throw error;
  }
}

/** Create a dated event in an owned schedule. @param {string} userId @param {string} scheduleId @param {object} input @returns {Promise<object>} @throws {Error} */
async function createEvent(userId, scheduleId, input) {
  const event = getEventInput(input);
  validateEvent(event);
  const result = await pool.query(
    `WITH owned_schedule AS (
       SELECT id FROM schedules
        WHERE id = $1 AND owner_user_id = $2 AND deleted_at IS NULL
     )
     INSERT INTO events (
       schedule_id, owner_user_id, title, start_at, end_at, timezone,
       description, modality, color, priority, status,
       recurrence_rule, reminder_offset_minutes, notes
     )
     SELECT id, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
       FROM owned_schedule
    RETURNING ${RETURNING_EVENT_COLUMNS}`,
    [
      scheduleId, userId, event.title, event.start_at, event.end_at, event.timezone,
      event.description, event.modality, event.color,
      event.priority, event.status, event.recurrence_rule,
      event.reminder_offset_minutes, event.notes
    ]
  );
  if (!result.rows.length) {
    const error = new Error('Schedule not found');
    error.status = 404;
    throw error;
  }
  return result.rows[0];
}

/** Update a dated event owned by a user. @param {string} userId @param {string} eventId @param {object} input @returns {Promise<object>} @throws {Error} */
async function updateEvent(userId, eventId, input) {
  const event = getEventInput(input);
  validateEvent(event);
  const result = await pool.query(
    `UPDATE events e
        SET title = $1, start_at = $2, end_at = $3, timezone = $4,
            description = $5, modality = $6, color = $7, priority = $8,
            status = $9, recurrence_rule = $10, reminder_offset_minutes = $11,
            notes = $12
      WHERE e.id = $13 AND e.owner_user_id = $14 AND e.deleted_at IS NULL
      RETURNING ${RETURNING_EVENT_COLUMNS}`,
    [
      event.title, event.start_at, event.end_at, event.timezone, event.description,
      event.modality, event.color, event.priority, event.status,
      event.recurrence_rule, event.reminder_offset_minutes, event.notes, eventId, userId
    ]
  );
  if (!result.rows.length) {
    const error = new Error('Event not found');
    error.status = 404;
    throw error;
  }
  return result.rows[0];
}

/** Soft-delete a dated event owned by a user. @param {string} userId @param {string} eventId @returns {Promise<void>} @throws {Error} */
async function deleteEvent(userId, eventId) {
  const result = await pool.query(
    `UPDATE events SET deleted_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND owner_user_id = $2 AND deleted_at IS NULL
      RETURNING id`,
    [eventId, userId]
  );
  if (!result.rows.length) {
    const error = new Error('Event not found');
    error.status = 404;
    throw error;
  }
}

/** Find events whose time ranges overlap the requested interval. @param {string} userId @param {string|null} eventId @param {string} startAt @param {string} endAt @param {string|null} scheduleId @returns {Promise<Array<object>>} @throws {Error} */
async function findConflicts(userId, eventId, startAt, endAt, scheduleId) {
  // Half-open ranges treat adjacent events as non-overlapping while catching shared time.
  const result = await pool.query(
    `SELECT ${EVENT_COLUMNS}
       FROM events e
      WHERE e.owner_user_id = $1
        AND e.deleted_at IS NULL
        AND ($2::uuid IS NULL OR e.id <> $2::uuid)
        AND ($5::uuid IS NULL OR e.schedule_id = $5::uuid)
        AND e.event_window && tstzrange($3::timestamptz, $4::timestamptz, '[)')
      ORDER BY e.start_at`,
    [userId, eventId || null, startAt, endAt, scheduleId || null]
  );
  return result.rows;
}

/**
 * Compute a deterministic fingerprint for a user's schedules (and context/events for full view).
 * @param {string} userId
 * @param {'full' | 'summary'} [view]
 * @returns {Promise<string>}
 */
async function getSchedulesFingerprint(userId, view = 'full') {
  if (view === 'summary') {
    const result = await pool.query(
      `SELECT md5(COALESCE(string_agg(s.id::text || s.updated_at::text, ',' ORDER BY s.id), '')) AS fingerprint
         FROM schedules s
        WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL`,
      [userId]
    );
    return result.rows[0]?.fingerprint || '';
  }

  if (view === 'weekly') {
    const result = await pool.query(
      `SELECT md5(concat_ws('|',
         (SELECT COALESCE(string_agg(s.id::text || s.updated_at::text, ',' ORDER BY s.id), '')
            FROM schedules s
           WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL),
         (SELECT COALESCE(string_agg(sc.schedule_id::text || sc.updated_at::text, ',' ORDER BY sc.schedule_id), '')
            FROM schedule_context sc JOIN schedules s ON s.id = sc.schedule_id
           WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL AND sc.deleted_at IS NULL)
       )) AS fingerprint`,
      [userId]
    );
    return result.rows[0]?.fingerprint || '';
  }

  const result = await pool.query(
    `SELECT md5(concat_ws('|',
       (SELECT COALESCE(string_agg(s.id::text || s.updated_at::text, ',' ORDER BY s.id), '')
          FROM schedules s
         WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL),
       (SELECT COALESCE(string_agg(sc.schedule_id::text || sc.updated_at::text, ',' ORDER BY sc.schedule_id), '')
          FROM schedule_context sc JOIN schedules s ON s.id = sc.schedule_id
         WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL AND sc.deleted_at IS NULL),
       (SELECT COALESCE(string_agg(e.id::text || e.updated_at::text, ',' ORDER BY e.id), '')
          FROM events e JOIN schedules s ON s.id = e.schedule_id
         WHERE s.owner_user_id = $1 AND s.deleted_at IS NULL AND e.deleted_at IS NULL)
     )) AS fingerprint`,
    [userId]
  );
  return result.rows[0]?.fingerprint || '';
}

module.exports = {
  normalizeConfiguration,
  listSchedules,
  getSchedulesFingerprint,
  createSchedule,
  updateSchedule,
  deleteSchedule,
  createEvent,
  updateEvent,
  deleteEvent,
  findConflicts
};
