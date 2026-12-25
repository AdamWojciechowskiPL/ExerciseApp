// ExerciseApp/tests/test_clinical_rule_engine.v2.js
'use strict';

// --- MOCK ENVIRONMENT VARIABLES ---
process.env.AUTH0_ISSUER_BASE_URL = 'https://mock.auth0.com';
process.env.NETLIFY_DATABASE_URL = 'postgres://mock:mock@localhost:5432/mock';
process.env.AUTH0_AUDIENCE = 'mock-audience';
process.env.CONTEXT = 'dev';

const test = require('node:test');
const assert = require('node:assert/strict');
const { requireApp } = require('./_test_helpers.v2');

const clinical = requireApp('netlify/functions/_clinical-rule-engine.js');

test('Equipment: case-insensitive matching', () => {
  // FIX: checkEquipment expects a Set as the second argument
  const userEq = new Set(['hantle', 'gumy']);
  
  // Case match check
  const ex1 = { equipment: ['Hantle'] };
  assert.equal(clinical.checkEquipment(ex1, userEq), true, 'Should match Hantle with hantle');

  // Negative check
  const exMat = { equipment: ['mata'] };
  assert.equal(clinical.checkEquipment(exMat, userEq), false, 'Should fail if user lacks mat');
});

test('Foot injury blocks moderate/high impact', () => {
  // FIX: Use buildUserContext to ensure ctx is complete (painZoneSet, etc.)
  const ctx = clinical.buildUserContext({ physical_restrictions: ['foot_injury'] });
  
  const ex = { id: 'test1', is_foot_loading: true, impact_level: 'high', position: 'standing' };
  
  const res = clinical.checkExerciseAvailability(ex, ctx);
  
  // Implementation returns { allowed: false, reason: 'physical_restriction' }
  assert.equal(res.allowed, false, 'Should block high impact for foot injury');
});

test('No twisting blocks rotation/transverse planes', () => {
  const ctx = clinical.buildUserContext({ physical_restrictions: ['no_twisting'] });

  const exRot = { id: 'rot', primary_plane: 'rotation', position: 'standing' };
  assert.equal(clinical.checkExerciseAvailability(exRot, ctx).allowed, false, 'Should block rotation');

  const exTrans = { id: 'trans', primary_plane: 'transverse', position: 'standing' };
  assert.equal(clinical.checkExerciseAvailability(exTrans, ctx).allowed, false, 'Should block transverse');
});

test('Reported trigger direction blocks from day one and relaxes after three green sessions', () => {
  const wizard = { trigger_movements: ['bending_forward'] };
  const ctx = clinical.buildUserContext(wizard);
  assert.equal(ctx.tolerancePattern, 'flexion_intolerant');

  const flexion = { id: 'flex1', primary_plane: 'flexion', tolerance_tags: [] };
  assert.deepEqual(clinical.checkExerciseAvailability(flexion, ctx), { allowed: false, reason: 'biomechanics_mismatch' });

  const tagged = { id: 'flex2', primary_plane: 'flexion', tolerance_tags: ['ok_for_flexion_intolerant'] };
  assert.equal(clinical.checkExerciseAvailability(tagged, ctx).allowed, true);

  const relaxed = clinical.buildUserContext(wizard, { painStatus: 'green', greenStreak: 3 });
  assert.deepEqual(clinical.checkExerciseAvailability(flexion, relaxed), { allowed: true, reason: 'directional_bias' });

  const worseAgain = clinical.buildUserContext(wizard, { greenStreak: 3, directionalNegative24hCount: 2 });
  assert.equal(clinical.checkExerciseAvailability(flexion, worseAgain).allowed, false);
});

test('Relief movement alone is only a soft hint until two worsenings confirm it', () => {
  const flexion = { id: 'flex1', primary_plane: 'flexion' };
  const hint = clinical.buildUserContext({ relief_movements: ['bending_backward'] });
  assert.deepEqual(clinical.checkExerciseAvailability(flexion, hint), { allowed: true, reason: 'directional_bias' });

  const confirmed = clinical.buildUserContext({ relief_movements: ['bending_backward'] }, { directionalNegative24hCount: 2 });
  assert.equal(clinical.checkExerciseAvailability(flexion, confirmed).allowed, false);
});

test('US-11: engine tolerates new spine_motion_profile field (NULL-safe)', () => {
  const ctx = clinical.buildUserContext({}); // Neutral context
  
  const ex = { 
    id: 'test_us11',
    spineMotionProfile: null, // Should be handled safely
    primary_plane: 'sagittal'
  };

  // Direct check of passesTolerancePattern which uses this field
  const res = clinical.passesTolerancePattern(ex, 'flexion_intolerant');
  assert.equal(typeof res, 'boolean');
  assert.equal(res, true, 'Should default to neutral behavior on null profile');
});

test('Diagnosis hard contraindications apply even with zero pain inputs', () => {
  const ctx = clinical.buildUserContext({
    pain_locations: [],
    pain_intensity: 0,
    daily_impact: 0,
    medical_diagnosis: ['acl_rehab']
  });
  const highKneeLoadExercise = {
    id: 'knee_high_load',
    knee_load_level: 'high',
    spine_load_level: 'low',
    impact_level: 'low'
  };

  assert.equal(
    clinical.violatesDiagnosis(highKneeLoadExercise, ctx),
    true,
    'acl_rehab should still block high knee load even in no-pain path'
  );
});

test('Knee ROM: stable case uses soft cap (penalty instead of hard block)', () => {
  const ctx = clinical.buildUserContext({
    pain_locations: ['knee'],
    pain_intensity: 3,
    daily_impact: 2,
    medical_diagnosis: ['knee_oa']
  });
  ctx.directionalNegative24hCount = 0;

  const ex = {
    id: 'knee-soft',
    knee_load_level: 'low',
    is_foot_loading: true,
    kneeFlexionApplicability: true,
    kneeFlexionMaxDeg: 80
  };

  const policy = clinical.getKneeRomPolicy(ex, ctx);
  assert.equal(policy.blocked, false);
  assert.equal(policy.capMode, 'soft');
  assert.equal(policy.softPenalty < 1, true);
});

test('Knee ROM: repeated 24h flare escalates to hard cap', () => {
  const ctx = clinical.buildUserContext({
    pain_locations: ['knee'],
    pain_intensity: 3,
    daily_impact: 2,
    medical_diagnosis: ['meniscus_tear']
  });
  ctx.directionalNegative24hCount = 2;

  const ex = {
    id: 'knee-hard',
    knee_load_level: 'low',
    is_foot_loading: true,
    kneeFlexionApplicability: true,
    kneeFlexionMaxDeg: 80
  };

  const policy = clinical.getKneeRomPolicy(ex, ctx);
  assert.equal(policy.blocked, true);
  assert.equal(policy.capMode, 'hard');
  assert.equal(clinical.violatesDiagnosis(ex, ctx), true);
});
