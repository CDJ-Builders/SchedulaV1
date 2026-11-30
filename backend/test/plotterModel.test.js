'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Model = require('../../frontend/scripts/plotterModel');
const { normalizeConfiguration } = require('../services/scheduleService');

test('timeline keeps the 7 AM start unless a class begins earlier', () => {
  assert.equal(Model.getTimelineStartMinutes([
    { weekdays: ['Monday'], start_time: '08:30', end_time: '09:30' },
    { weekdays: ['Tuesday'], start_time: '07:00', end_time: '08:00' }
  ]), 420);
  assert.equal(Model.getTimelineStartMinutes([
    { weekdays: ['Monday'], start_time: '06:45', end_time: '08:00' }
  ]), 360);
});

test('timeline also expands for dated events before 7 AM', () => {
  const start = new Date(2026, 0, 1, 5, 35);
  const end = new Date(2026, 0, 1, 6, 20);
  assert.equal(Model.getTimelineStartMinutes([], [{ start_at: start.toISOString(), end_at: end.toISOString() }]), 300);
});

test('resolveBlockStyle combines batch defaults, block fields, and overrides', () => {
  const style = Model.resolveBlockStyle({ title: 'Math', notes: '', overrides: { title: 'Algebra', color: '#123456' } }, { color: '#ffffff', fontColor: '#222222' });
  assert.deepEqual(style, { color: '#123456', fontColor: '#222222', title: 'Algebra', description: '', notes: '', fontFamily: 'system', fontGradient: false, gradient: false });
});

test('block selection can add and remove multiple IDs without mutating prior state', () => {
  const initial = new Set();
  const oneSelected = Model.setBlockSelected(initial, 'block-a', true);
  const twoSelected = Model.setBlockSelected(oneSelected, 'block-b', true);
  const oneRemaining = Model.setBlockSelected(twoSelected, 'block-a', false);

  assert.deepEqual([...initial], []);
  assert.deepEqual([...oneSelected], ['block-a']);
  assert.deepEqual([...twoSelected], ['block-a', 'block-b']);
  assert.deepEqual([...oneRemaining], ['block-b']);
});

test('batch updates change defaults and preserve overrides unless overwrite is enabled', () => {
  const blocks = [{ id: 'a', title: 'A', overrides: { color: '#111111' } }, { id: 'b', title: 'B' }];
  const defaults = { color: '#ffffff', fontColor: '#000000' };
  const skipped = Model.applyBatch(blocks, defaults, { color: '#abcdef' }, { skipOverridden: true });
  assert.equal(skipped.batchDefaults.color, '#abcdef');
  assert.equal(skipped.blocks[0].overrides.color, '#111111');
  assert.equal(skipped.blocks[1].overrides, undefined);
  assert.equal(Model.resolveBlockStyle(skipped.blocks[0], skipped.batchDefaults).color, '#111111');
  assert.equal(Model.resolveBlockStyle(skipped.blocks[1], skipped.batchDefaults).color, '#abcdef');
  const overwritten = Model.applyBatch(blocks, defaults, { color: '#abcdef' }, { skipOverridden: false });
  assert.equal(overwritten.batchDefaults.color, '#abcdef');
  assert.equal(overwritten.blocks[0].overrides, undefined);
});

test('per-field and all-field reset clear only requested overrides', () => {
  const blocks = [{ id: 'a', title: 'A', overrides: { color: '#111111', title: 'Custom' } }];
  const one = Model.clearBlockOverride(blocks, 'a', 'color');
  assert.deepEqual(one[0].overrides, { title: 'Custom' });
  const all = Model.clearBlockOverride(one, 'a');
  assert.equal(all[0].overrides, undefined);
});

test('setting an inherited value does not store a redundant override', () => {
  const defaults = { color: '#ffffff', fontColor: '#222222' };
  const blocks = Model.setBlockOverride([{ id: 'a', title: 'A' }], 'a', { color: '#ffffff' }, defaults);
  assert.equal(blocks[0].overrides, undefined);
});

test('legacy block configuration remains valid without IDs or overrides', () => {
  const [block] = normalizeConfiguration([{ title: 'Class', description: '', weekdays: ['Monday'], start_time: '09:00', end_time: '10:00', modality: 'onsite' }]);
  assert.equal(block.title, 'Class');
  assert.equal(block.id, undefined);
  assert.equal(block.overrides, undefined);
});

test('configuration validation preserves valid overrides and rejects invalid styles', () => {
  const [block] = normalizeConfiguration([{ id: 'block-1', title: 'Class', description: '', weekdays: ['Monday'], start_time: '09:00', end_time: '10:00', modality: 'onsite', overrides: { color: '#aabbcc', title: 'Lab' } }]);
  assert.deepEqual(block.overrides, { color: '#aabbcc', title: 'Lab' });
  const [styledBlock] = normalizeConfiguration([{
    title: 'Class', weekdays: ['Monday'], start_time: '09:00', end_time: '10:00',
    overrides: { gradient: true, fontGradient: false, fontFamily: 'georgia' }
  }]);
  assert.deepEqual(styledBlock.overrides, { gradient: true, fontGradient: false, fontFamily: 'georgia' });
  assert.throws(() => normalizeConfiguration([{ title: 'Class', weekdays: ['Monday'], start_time: '09:00', end_time: '10:00', overrides: { color: 'red' } }]), /six-digit hex color/);
  assert.throws(() => normalizeConfiguration([{ title: 'Class', weekdays: ['Monday'], start_time: '09:00', end_time: '10:00', overrides: { gradient: 'true' } }]), /must be a boolean/);
  assert.throws(() => normalizeConfiguration([{ title: 'Class', weekdays: ['Monday'], start_time: '09:00', end_time: '10:00', overrides: { fontFamily: 'Comic Sans' } }]), /supported block font/);
  assert.throws(() => normalizeConfiguration([{ title: 'Class', weekdays: ['Monday'], start_time: '09:00', end_time: '10:00', overrides: { unexpected: 'value' } }]), /Unsupported block override/);
});

test('configuration validation preserves valid team commitment identity', () => {
  const [block] = normalizeConfiguration([{
    id: 'team-event-123',
    title: 'Study group',
    weekdays: ['Tuesday'],
    start_time: '10:00',
    end_time: '11:00',
    team_event: {
      type: 'commitment',
      team_id: '123e4567-e89b-12d3-a456-426614174000',
      proposal_id: '223e4567-e89b-12d3-a456-426614174000',
      team_name: 'Study Crew'
    }
  }]);

  assert.equal(block.id, 'team-event-123');
  assert.deepEqual(block.team_event, {
    type: 'commitment',
    team_id: '123e4567-e89b-12d3-a456-426614174000',
    proposal_id: '223e4567-e89b-12d3-a456-426614174000',
    team_name: 'Study Crew'
  });
  assert.throws(() => normalizeConfiguration([{
    title: 'Study group',
    weekdays: ['Tuesday'],
    start_time: '10:00',
    end_time: '11:00',
    team_event: { type: 'commitment', team_id: 'not-a-uuid' }
  }]), /team_event must identify a valid team commitment/);
});
