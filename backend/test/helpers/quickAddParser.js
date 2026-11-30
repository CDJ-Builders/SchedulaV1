'use strict';

const winkNLP = require('wink-nlp');
const model = require('wink-eng-lite-web-model');
const QuickAddParser = require('../../../frontend/scripts/quickAddParser');

const nlp = winkNLP(model, ['pos']);
const runtime = { nlp, model };
const FIXED_NOW = new Date(2026, 11, 1, 12, 0, 0);

function parse(input) {
  return QuickAddParser.parseWithRuntime(input, runtime, { now: FIXED_NOW });
}

module.exports = { QuickAddParser, runtime, FIXED_NOW, parse };
