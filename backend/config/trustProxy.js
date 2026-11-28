'use strict';

function parseTrustProxy(value) {
  if (value === undefined || value === null || value === '' || value === 'false') return false;
  if (value === 'true') return true;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

module.exports = { parseTrustProxy };
