'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const QuickAddParser = require('../../frontend/scripts/quickAddParser');

const stopWords = new Set(['a', 'an', 'for', 'in', 'is', 'my', 'the', 'to', 'with']);
const fakeRuntime = {
  nlp: {
    its: {
      value: 'value',
      normal: 'normal',
      lemma: 'lemma',
      stem: 'stem',
      stopWordFlag: 'stopWordFlag'
    },
    readDoc(text) {
      const values = text.match(/[a-z]+|\d+|[^\s]/g) || [];
      const records = values.map(value => ({
        value,
        normal: value.toLowerCase(),
        lemma: value.toLowerCase() === 'meetings' ? 'meeting' : value.toLowerCase(),
        stem: value.toLowerCase() === 'meetings' ? 'meet' : value.toLowerCase(),
        stopWordFlag: stopWords.has(value.toLowerCase())
      }));
      return {
        tokens() {
          return {
            out(property) {
              return records.map(record => record[property]);
            }
          };
        }
      };
    }
  },
  model: {}
};

function parse(input) {
  return QuickAddParser.parseWithRuntime(input, fakeRuntime);
}

test('parses a multi-day class with inferred AM/PM and descriptive room/instructor details', () => {
  assert.deepEqual(parse('CS321 Mon/Wed 1-2:30pm rm 402 Sir Reyes'), {
    intent: 'block',
    blocks: [
      {
        title: 'CS321',
        description: 'rm 402 · Sir Reyes',
        weekdays: ['Monday'],
        start_time: '13:00',
        end_time: '14:30',
        modality: 'onsite'
      },
      {
        title: 'CS321',
        description: 'rm 402 · Sir Reyes',
        weekdays: ['Wednesday'],
        start_time: '13:00',
        end_time: '14:30',
        modality: 'onsite'
      }
    ]
  });
});

test('parses Taglish meeting requests and exposes unsupported date/time constraints', () => {
  assert.deepEqual(parse('may meeting tayo bukas ng hapon, 1 hr'), {
    intent: 'meeting',
    title: 'Meeting',
    durationMinutes: 60,
    constraints: ['tomorrow', 'a time of day'],
    needsDuration: false
  });
});

test('parses smart scheduler title and whole-hour duration', () => {
  assert.deepEqual(parse('find time for team mtg 2 hrs this week'), {
    intent: 'meeting',
    title: 'team meeting',
    durationMinutes: 120,
    constraints: ['a specific week'],
    needsDuration: false
  });
});

test('parses a day-scoped cancellation request', () => {
  assert.deepEqual(parse('cancel my friday class'), {
    intent: 'delete',
    weekday: 'Friday',
    subject: '',
    subjectLabel: 'class'
  });
});

test('parses Filipino weekday names in a recurring block', () => {
  assert.deepEqual(parse('BIO lunes 8-9am'), {
    intent: 'block',
    blocks: [{
      title: 'BIO',
      description: '',
      weekdays: ['Monday'],
      start_time: '08:00',
      end_time: '09:00',
      modality: 'onsite'
    }]
  });
});

test('normalizes Taglish schedule language and filters custom stop words', () => {
  const analysis = QuickAddParser.buildAnalysis('May meeting tayo bukas ng hapon', fakeRuntime);
  assert.match(analysis.scheduleText, /tomorrow/);
  assert.match(analysis.scheduleText, /afternoon/);
  assert.equal(analysis.has('meeting'), true);
  assert.equal(analysis.semanticText.includes('tayo'), false);
});

test('uses wink lemma and stem forms in intent analysis', () => {
  const analysis = QuickAddParser.buildAnalysis('meetings', fakeRuntime);
  assert.equal(analysis.has('meeting'), true);
  assert.equal(analysis.has('meet'), true);
});

test('rejects incomplete block details and unsupported fractional-hour durations', () => {
  assert.equal(parse('CS321 Mon 1pm').intent, 'error');
  assert.equal(parse('find time for a meeting 1.5 hrs').needsDuration, true);
});
