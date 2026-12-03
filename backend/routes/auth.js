const express = require('express');
const router = express.Router();
const authService = require('../services/authService');
const asyncHandler = require('../utils/asyncHandler');
const { isNonEmptyString, normalizeEmail, isPlausibleEmail } = require('../middleware/validation');
const { isValidPassword } = require('../utils/passwordPolicy');
const { LOCAL_DEV_MODE } = require('../config/env');
const { authenticateUnattestedToken } = require('../middleware/auth');
const { pool } = require('../config/database');
const auditService = require('../services/auditService');

router.get('/runtime-config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ localDevMode: LOCAL_DEV_MODE });
});

/**
 * POST /api/signup
 * Auth: Public; submitted tokens are required for refresh and logout.
 * Body: JSON request fields are validated by the handler.
 */
router.post('/signup', asyncHandler(async (req, res) => {
  const { email, password, ageConfirmed, termsAccepted } = req.body;
  const normalizedEmail = normalizeEmail(email);
  if (!isPlausibleEmail(normalizedEmail) || !isNonEmptyString(password) || ageConfirmed !== true || termsAccepted !== true) {
    return res.status(400).json({ error: 'Email, password, age, and Terms confirmation are required' });
  }
  if (!isValidPassword(password)) return res.status(400).json({ error: 'Password must be at least 6 characters and include a number, an uppercase letter, and a lowercase letter.' });

  try {
    const result = await authService.signup(normalizedEmail, password);
    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      alreadySent: Boolean(result.alreadySent),
      ...(result.devPin ? { devPin: result.devPin } : {}),
      message: result.alreadySent
        ? 'A verification PIN is already pending for this email address.'
        : 'A 6-digit verification PIN has been sent to your email address.'
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Server error' });
  }
}));


router.post('/confirm-attestation', authenticateUnattestedToken, asyncHandler(async (req, res) => {
  if (req.body?.ageConfirmed !== true || req.body?.termsAccepted !== true) return res.status(400).json({ error: 'Age and Terms confirmation are required.' });
  await pool.query(
    "UPDATE users SET age_attested_at = COALESCE(age_attested_at, CURRENT_TIMESTAMP), terms_version = '2026-12' WHERE id = $1 AND deleted_at IS NULL",
    [req.user.user_id]
  );
  res.json({ confirmed: true });
}));

router.post('/resend-signup-pin', asyncHandler(async (req, res) => {
  const normalizedEmail = normalizeEmail(req.body.email);
  if (!isPlausibleEmail(normalizedEmail)) return res.status(400).json({ error: 'A valid email is required.' });
  try {
    const devPin = await authService.resendSignupPin(normalizedEmail);
    res.set('Cache-Control', 'no-store');
    res.json({ message: 'A new signup verification PIN has been sent.', ...(devPin ? { devPin } : {}) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Server error' });
  }
}));

/**
 * POST /api/verify-signup
 * Auth: Public; submitted tokens are required for refresh and logout.
 * Body: JSON request fields are validated by the handler.
 */
router.post('/verify-signup', asyncHandler(async (req, res) => {
  const { email, pin } = req.body;
  const normalizedEmail = normalizeEmail(email);
  if (!isPlausibleEmail(normalizedEmail) || !/^\d{6}$/.test(String(pin || ''))) {
    return res.status(400).json({ error: 'A valid email and 6-digit PIN are required.' });
  }
  try {
    const result = await authService.verifySignup(normalizedEmail, String(pin));
    req.user = { user_id: result.user_id, role: 'user' };
    await auditService.record(null, req, { action: 'signup.verified', resource: 'user', resourceId: result.user_id }).catch(() => {});
    res.status(201).json(result);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Server error' });
  }
}));

/**
 * POST /api/login
 * Auth: Public; submitted tokens are required for refresh and logout.
 * Body: JSON request fields are validated by the handler.
 */
router.post('/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const normalizedEmail = normalizeEmail(email);
  if (!isPlausibleEmail(normalizedEmail) || !isNonEmptyString(password)) {
    return res.status(400).json({ error: 'Invalid email or password' });
  }

  try {
    const result = await authService.login(normalizedEmail, password);
    req.user = { user_id: result.user.user_id, role: result.user.role };
    await auditService.record(null, req, { action: 'login.success', resource: 'user', resourceId: result.user.user_id }).catch(() => {});
    res.json(result);
  } catch (error) {
    await auditService.record(null, req, { action: 'login.failure', resource: 'user' }).catch(() => {});
    res.status(error.status || 500).json({ error: error.message || 'Server error' });
  }
}));

/**
 * POST /api/refresh
 * Auth: Public; submitted tokens are required for refresh and logout.
 * Body: JSON request fields are validated by the handler.
 */
router.post('/refresh', asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) {
    return res.status(400).json({ error: 'Refresh token is required' });
  }

  try {
    const result = await authService.refresh(refreshToken);
    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Server error' });
  }
}));

/**
 * POST /api/logout
 * Auth: Public; submitted tokens are required for refresh and logout.
 * Body: JSON request fields are validated by the handler.
 */
router.post('/logout', asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  await authService.logout(refreshToken);
  res.json({ message: 'Successfully logged out' });
}));

/**
 * POST /api/forgot-password
 * Auth: Public; submitted tokens are required for refresh and logout.
 * Body: JSON request fields are validated by the handler.
 */
router.post('/forgot-password', asyncHandler(async (req, res) => {
  const { email } = req.body;
  const normalizedEmail = normalizeEmail(email);
  if (!isPlausibleEmail(normalizedEmail)) {
    return res.status(400).json({ error: 'Email is required' });
  }

  try {
    await authService.forgotPassword(normalizedEmail);
    res.json({ message: 'If that email address exists in our database, we will send a password reset PIN.' });
  } catch (error) {
    if (error.exists === false) {
      return res.status(404).json({ error: error.message, exists: false });
    }
    res.status(error.status || 500).json({ error: error.message || 'Server error' });
  }
}));

router.post('/resend-reset-pin', asyncHandler(async (req, res) => {
  const normalizedEmail = normalizeEmail(req.body.email);
  if (!isPlausibleEmail(normalizedEmail)) return res.status(400).json({ error: 'Email is required' });
  try {
    await authService.resendResetPin(normalizedEmail);
    res.json({ message: 'A new password reset PIN has been sent.' });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Server error' });
  }
}));

/**
 * POST /api/reset-password
 * Auth: Public; submitted tokens are required for refresh and logout.
 * Body: JSON request fields are validated by the handler.
 */
router.post('/reset-password', asyncHandler(async (req, res) => {
  const { token, pin, email, password } = req.body;
  const resetPin = pin || token;
  const normalizedEmail = normalizeEmail(email);
  
  if (!resetPin || !isNonEmptyString(password) || !isPlausibleEmail(normalizedEmail)) {
    return res.status(400).json({ error: 'Email, PIN, and new password are required' });
  }
  if (!isValidPassword(password)) return res.status(400).json({ error: 'Password must be at least 6 characters and include a number, an uppercase letter, and a lowercase letter.' });

  try {
    const result = await authService.resetPassword(resetPin, normalizedEmail, password);
    req.user = { user_id: result.user_id, role: 'user' };
    await auditService.record(null, req, { action: 'password.reset', resource: 'user', resourceId: result.user_id }).catch(() => {});
    res.json({ message: 'Password has been reset successfully.' });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Server error' });
  }
}));

module.exports = router;
