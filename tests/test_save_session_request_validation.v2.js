'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { requireApp } = require('./_test_helpers.v2');

const validation = requireApp('save-session/request-validation.js');

test('validateSaveSessionRequest: rejects missing required fields', () => {
  const result = validation.validateSaveSessionRequest({});
  assert.equal(result.ok, false);
  assert.equal(result.response.statusCode, 400);
});

test('validateSaveSessionRequest: rejects invalid difficulty rating payload', () => {
  const result = validation.validateSaveSessionRequest({
    planId: 'p1',
    startedAt: '2024-01-01T10:00:00.000Z',
    completedAt: '2024-01-01T11:00:00.000Z',
    exerciseDifficultyRatings: [{ exerciseId: 'ex1', difficultyRating: 5 }]
  });

  assert.equal(result.ok, false);
  assert.equal(result.response.statusCode, 400);
  assert.match(result.response.body, /difficultyRating/);
});

test('validateSaveSessionRequest: accepts pain_monitoring feedback and rejects other shapes', () => {
  const validate = (feedback) => validation.validateSaveSessionRequest({
    planId: 'p1',
    startedAt: '2024-01-01T10:00:00.000Z',
    completedAt: '2024-01-01T11:00:00.000Z',
    feedback
  });
  const valid = { type: 'pain_monitoring', schema_version: 1, baseline_nprs: 2, during: { max_nprs: 3 } };

  assert.equal(validate(valid).ok, true);
  assert.equal(validate({ type: 'tension', value: 1 }).ok, false);
  assert.equal(validate({ ...valid, during: { max_nprs: 11 } }).ok, false);
  assert.equal(validate({ ...valid, during: {} }).ok, false, 'no default answer');
});
