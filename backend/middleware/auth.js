const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/env');
const { pool } = require('../config/database');

/**
 * Express Middleware to verify JWT authentication token from request headers.
 * Populates req.user with decoded token data (e.g. user_id) on success.
 * @param {object} req Express request
 * @param {object} res Express response
 * @param {Function} next Express next callback
 * @returns {void}
 * @throws {Error} Database errors are returned as a safe 500 response.
 */
const SESSION_CHECK_SQL = `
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
SELECT EXISTS (SELECT 1 FROM valid) AS valid,
       (SELECT age_attested_at IS NOT NULL FROM users WHERE id = $2 AND deleted_at IS NULL) AS age_attested,
       (SELECT role FROM users WHERE id = $2 AND deleted_at IS NULL) AS account_role;
`;

/**
 * Factory for JWT authentication middleware, allowing dependency injection in unit tests.
 * @param {object} [deps]
 * @param {Function} [deps.query] Database query function
 * @param {Function} [deps.verify] JWT verify function
 * @param {string} [deps.secret] JWT secret
 * @returns {Function} Express middleware
 */
function createAuthenticateToken({
  query = (sql, params) => pool.query(sql, params),
  verify = jwt.verify,
  secret = JWT_SECRET,
  allowUnattested = false
} = {}) {
  return (req, res, next) => {
    if (!secret) {
      return res.status(500).json({ error: 'Server misconfiguration' });
    }
    const token = req.header('Authorization')?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Access denied' });

    verify(token, secret, (err, user) => {
      if (err) return res.status(401).json({ error: 'Invalid or expired token' });
      if (!user?.session_id) return res.status(401).json({ error: 'Session expired' });

      // Validate the session on every request while throttling last_activity_at writes to 60s.
      query(SESSION_CHECK_SQL, [user.session_id, user.user_id])
        .then(result => {
          if (!result.rows?.[0]?.valid) {
            return res.status(401).json({ error: 'Session expired' });
          }
          if (result.rows?.[0]?.age_attested === false && !allowUnattested) {
            return res.status(403).json({ error: 'Confirm that you are at least 18 and accept the updated Terms to continue.', requiresAgeAttestation: true });
          }
          req.user = result.rows[0]?.account_role ? { ...user, role: result.rows[0].account_role } : user;
          next();
        })
        .catch(() => res.status(500).json({ error: 'Unable to verify session' }));
    });
  };
}

const authenticateToken = createAuthenticateToken();
const authenticateUnattestedToken = createAuthenticateToken({ allowUnattested: true });

module.exports = { authenticateToken, authenticateUnattestedToken, createAuthenticateToken };
