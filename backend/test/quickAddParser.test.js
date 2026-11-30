'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { QuickAddParser, runtime, parse, FIXED_NOW } = require('./helpers/quickAddParser');
const QuickAddExamples = require('../../frontend/scripts/quickAddExamples');

function valueFor(result, key) {
  if (key === 'weekdays') {
    if (result.intent === 'block') return result.blocks.flatMap(block => block.weekdays);
    if (Array.isArray(result.weekdays)) return result.weekdays;
    return result.when.weekdays;
  }
  if (key === 'date' || key === 'timeOfDay') return result.when[key];
  if (key === 'title') return result.intent === 'block' ? result.blocks[0].title : result.title;
  if (key === 'start_time' || key === 'end_time') return result.intent === 'block' ? result.blocks[0][key] : result[key];
  return result[key];
}

function assertGolden(input, expected) {
  const actual = parse(input);
  Object.entries(expected).forEach(([key, value]) => {
    assert.deepEqual(valueFor(actual, key), value, input + ' (' + key + ')');
  });
  return actual;
}

test('parses the shared examples as regression cases with real wink stopword and POS data', async t => {
  for (const example of QuickAddExamples.examples) {
    await t.test(example.category + ': ' + example.text, () => {
      assertGolden(example.text, example.expect);
    });
  }
});

test('parses a multi-day class and consumes room and instructor details', () => {
  const result = parse('CS321 Mon/Wed 1-2:30pm rm 402 Sir Reyes');
  assert.equal(result.intent, 'block');
  assert.equal(result.blocks.length, 2);
  assert.deepEqual(result.blocks.map(block => block.weekdays[0]), ['Monday', 'Wednesday']);
  assert.deepEqual(result.blocks.map(block => block.title), ['CS321', 'CS321']);
  assert.equal(result.blocks[0].description, 'rm 402 · Sir Reyes');
  assert.equal(result.blocks[0].start_time, '13:00');
  assert.equal(result.blocks[0].end_time, '14:30');
});

test('cleans wordy baseline titles and detects cancellation verbs after request framing', () => {
  assertGolden('please add a meeting on Thursday 8am to 10 am', {
    intent: 'block', action: 'add', context: 'meeting', title: 'Meeting',
    weekdays: ['Thursday'], start_time: '08:00', end_time: '10:00'
  });
  assertGolden('create a meeting Thursday 8-10am', {
    intent: 'block', action: 'add', context: 'meeting', title: 'Meeting',
    weekdays: ['Thursday'], start_time: '08:00', end_time: '10:00'
  });
  assertGolden('schedule me a meeting on friday 2pm to 4pm', {
    intent: 'block', action: 'add', context: 'meeting', title: 'Meeting',
    weekdays: ['Friday'], start_time: '14:00', end_time: '16:00'
  });
  assertGolden('add a project deadline on Monday 1-3pm', {
    intent: 'block', action: 'add', context: 'project', title: 'Project deadline',
    weekdays: ['Monday'], start_time: '13:00', end_time: '15:00'
  });
  assertGolden('can you cancel my friday class', {
    intent: 'delete', action: 'cancel', context: 'class', weekday: 'Friday', subject: ''
  });
});

test('recognizes supported time range forms and start plus duration', () => {
  const cases = [
    ['8 to 10', '08:00', '10:00'],
    ['from 8am till 10am', '08:00', '10:00'],
    ['13:00-14:30', '13:00', '14:30'],
    ['noon to 1:30pm', '12:00', '13:30'],
    ['12nn-1pm', '12:00', '13:00'],
    ['midnight to 1am', '00:00', '01:00']
  ];
  cases.forEach(([input, start, end]) => {
    const parsed = QuickAddParser.parseTimeRange(input);
    assert.ok(parsed, input);
    assert.deepEqual(Object.keys(parsed), ['start_time', 'end_time', 'matched']);
    assert.equal(parsed.start_time, start, input);
    assert.equal(parsed.end_time, end, input);
  });
  assert.equal(QuickAddParser.parseDuration('2 hours'), 120);
  assert.equal(QuickAddParser.parseDuration('30 minutes'), null);
  const block = parse('Writing Monday 8am for 2 hours');
  assert.equal(block.intent, 'block');
  assert.equal(block.blocks[0].start_time, '08:00');
  assert.equal(block.blocks[0].end_time, '10:00');
});

test('uses a fixed clock for relative weekday context', () => {
  const result = parse('CS321 tomorrow 1-2pm');
  assert.equal(FIXED_NOW.getFullYear(), 2026);
  assert.equal(result.when.date, '2026-12-02');
  assert.deepEqual(result.when.weekdays, ['Wednesday']);
  assert.deepEqual(result.blocks[0].weekdays, ['Wednesday']);
});

test('does not treat schedule as a command in the noun phrase “class schedule”', () => {
  const result = parse('class schedule Thursday 8-9am');
  assert.equal(result.intent, 'block');
  assert.equal(result.action, null);
  assert.equal(result.blocks[0].title, 'Class schedule');
});

test('keeps the may token out of the custom stopword list and provides a lexicon fallback', () => {
  const analysis = QuickAddParser.buildAnalysis('May meeting tayo bukas ng hapon', runtime);
  assert.equal(analysis.has('may'), true);
  assert.match(analysis.scheduleText, /tomorrow/);
  assert.match(analysis.scheduleText, /afternoon/);
  const fallback = QuickAddParser.parseWithRuntime('CS321 tomorrow 1-2pm', null, { now: FIXED_NOW });
  assert.equal(fallback.intent, 'block');
  assert.deepEqual(fallback.when.weekdays, ['Wednesday']);
});

test('falls back to deterministic parsing when wink ESM imports are unavailable', async () => {
  const result = await QuickAddParser.parse('CS321 Tuesday 8-9am', { now: FIXED_NOW });
  assert.equal(result.intent, 'block');
  assert.equal(result.blocks[0].title, 'CS321');
  assert.equal(result.blocks[0].start_time, '08:00');
});

test('returns action-specific errors for unsupported commands and missing schedule slots', () => {
  const unsupported = parse('move my Friday class to Monday');
  assert.equal(unsupported.intent, 'error');
  assert.equal(unsupported.action, 'unsupported');
  assert.match(unsupported.message, /Moving blocks isn’t supported yet/i);
  const missingTime = parse('add project work on Wednesday');
  assert.equal(missingTime.intent, 'error');
  assert.equal(missingTime.action, 'add');
  assert.match(missingTime.message, /Add a time range/i);
  assert.match(missingTime.message, /Try “.+” or “.+”/);
});

test('uses wink POS as a fallback for unknown leading verbs', () => {
  const result = parse('organize my Tuesday class');
  assert.equal(result.intent, 'error');
  assert.equal(result.action, 'unsupported');
});
