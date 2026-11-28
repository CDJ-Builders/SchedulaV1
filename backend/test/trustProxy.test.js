'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTrustProxy } = require('../config/trustProxy');

test('parseTrustProxy disables proxy trust when unset or false', () => {
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy(''), false);
  assert.equal(parseTrustProxy('false'), false);
});

test('parseTrustProxy parses booleans and numeric hop counts', () => {
  assert.equal(parseTrustProxy('true'), true);
  assert.equal(parseTrustProxy('2'), 2);
  assert.equal(parseTrustProxy('0'), 0);
});

test('parseTrustProxy preserves IP and CIDR values', () => {
  assert.equal(parseTrustProxy('127.0.0.1'), '127.0.0.1');
  assert.equal(parseTrustProxy('10.0.0.0/8, 192.168.0.0/16'), '10.0.0.0/8, 192.168.0.0/16');
});
