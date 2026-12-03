/**
 * Build a strong ETag for a schedules list response.
 * @param {string} view
 * @param {string} fingerprint
 * @returns {string}
 */
function buildSchedulesEtag(view, fingerprint) {
  return `"schedules-v1-${view}-${fingerprint || 'empty'}"`;
}

/**
 * Check whether an If-None-Match header matches the given ETag.
 * Handles `*`, comma-separated lists, and weak `W/` prefixes.
 * @param {string | undefined} ifNoneMatchHeader
 * @param {string} etag
 * @returns {boolean}
 */
function etagMatches(ifNoneMatchHeader, etag) {
  if (!ifNoneMatchHeader || !etag) return false;
  const trimmed = String(ifNoneMatchHeader).trim();
  if (!trimmed) return false;
  if (trimmed === '*') return true;

  const stripWeak = (value) => value.trim().replace(/^W\//i, '');
  const target = stripWeak(etag);
  return trimmed.split(',').some((candidate) => stripWeak(candidate) === target);
}

module.exports = { buildSchedulesEtag, etagMatches };
