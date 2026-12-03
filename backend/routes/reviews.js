const express = require('express');
const rateLimit = require('express-rate-limit');
const { pool } = require('../config/database');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
const REVIEW_MAX_LENGTH = 600;

const reviewLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  keyGenerator: req => String(req.user.user_id),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many reviews. Please try again later.' }
});

router.post('/reviews', authenticateToken, reviewLimiter, async (req, res) => {
  if (typeof req.body?.content !== 'string') {
    return res.status(400).json({ error: 'Review content must be a string.' });
  }
  const content = req.body.content.trim();
  if (!content) return res.status(400).json({ error: 'Review content cannot be empty.' });
  if ([...content].length > REVIEW_MAX_LENGTH) {
    return res.status(400).json({ error: `Review content cannot exceed ${REVIEW_MAX_LENGTH} characters.` });
  }

  try {
    const result = await pool.query(
      'INSERT INTO reviews (user_id, content) VALUES ($1, $2) RETURNING id, created_at',
      [req.user.user_id, content]
    );
    return res.status(201).json({ review: result.rows[0] });
  } catch {
    return res.status(500).json({ error: 'Unable to save your review. Please try again.' });
  }
});

module.exports = router;
