'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { requireApp, makeExercise } = require('./_test_helpers.v2');

const { shrinkSessionToTarget, estimateSessionDurationSeconds } = requireApp('generate-plan/engine.js');

const TOLERANCE_SEC = 60;

function makeSession(reps_or_time, is_unilateral, sets = '3') {
  const main = ['a', 'b', 'c'].map((id) => ({
    ...makeExercise({ id, is_unilateral }), sets, reps_or_time, calculated_timing: { rest_sec: 30, transition_sec: 5 }
  }));
  return { warmup: [], main, cooldown: [] };
}

function shrink(session, targetMin) {
  shrinkSessionToTarget(session, {}, {}, targetMin);
  assert.ok(estimateSessionDurationSeconds(session, {}, {}) <= targetMin * 60 + TOLERANCE_SEC, 'sesja mieści się w czasie');
  return session.main.map((ex) => `${ex.sets}x${ex.reps_or_time}`);
}

test('per-side reps are shortened before the second set on each side is dropped', () => {
  assert.deepEqual(shrink(makeSession('12/str.', true), 15), ['3x10/str.', '3x10/str.', '3x10/str.']);
});

test('per-side exercises lose reps and sets before any exercise is removed', () => {
  assert.deepEqual(shrink(makeSession('12/str.', true), 5), ['2x6/str.', '2x6/str.', '2x6/str.']);
});

test('timed per-side exercises are shortened before the second set on each side is dropped', () => {
  assert.deepEqual(shrink(makeSession('50 s', true), 10), ['3x35 s/str.', '3x35 s/str.', '3x35 s/str.']);
});

test('one set per side stays possible when there is no other way to fit the time', () => {
  const session = makeSession('6/str.', true);
  shrink(session, 5);
  assert.ok(session.main.every((ex) => Number(ex.sets) >= 2));
  assert.ok(session.main.some((ex) => ex.sets === '2'));
});

test('two-sided exercises are shortened as before', () => {
  assert.deepEqual(shrink(makeSession('12', false), 7), ['2x8', '2x8', '2x8']);
});
