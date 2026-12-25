'use strict';

process.env.AUTH0_ISSUER_BASE_URL = 'https://mock.auth0.com';
process.env.NETLIFY_DATABASE_URL = 'postgres://mock:mock@localhost:5432/mock';
process.env.AUTH0_AUDIENCE = 'mock-audience';
process.env.CONTEXT = 'dev';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { requireApp } = require('./_test_helpers.v2');

const plan = requireApp('generate-plan.js');
const canonical = requireApp('_wizard-canonical.js');

function makeEvent(body) {
  return {
    httpMethod: 'POST',
    headers: {
      'x-dev-user-id': 'user-test-medical-screening'
    },
    body: JSON.stringify(body)
  };
}

test('canonical diagnosis list covers clinical rule-engine diagnoses', () => {
  const canonicalDiagnosis = new Set(canonical.CANONICAL.medical_diagnosis || []);

  const clinicalSource = fs.readFileSync(path.resolve(__dirname, '..', 'shared', 'clinical-core', 'index.js'), 'utf8');
  const matches = [...clinicalSource.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  const diagnosisFromRules = new Set(matches.filter((v) => v.includes('_rehab') || ['chondromalacia', 'meniscus_tear', 'knee_oa', 'disc_herniation', 'spondylolisthesis'].includes(v)));

  for (const diagnosis of diagnosisFromRules) {
    assert.equal(canonicalDiagnosis.has(diagnosis), true, `missing diagnosis in canonical values: ${diagnosis}`);
  }
});

test('canonical aliases normalize backend diagnosis variants', () => {
  const payload = canonical.normalizeWizardPayload({
    medical_diagnosis: ['osteoarthritis', 'knee_osteoarthritis', 'spondylolisthesis_lumbar']
  });

  assert.deepEqual(payload.medical_diagnosis, ['knee_oa', 'spondylolisthesis']);
});



test('knee_oa and osteoarthritis alias trigger identical OA weighting logic', () => {
  const pool = [
    { category_id: 'patellofemoral_control' },
    { category_id: 'glute_activation' },
    { category_id: 'hip_extension' },
    { category_id: 'conditioning_cardio' }
  ];

  const baselineCtx = plan.safeBuildUserContext({ medical_diagnosis: [] });
  const kneeOaPayload = canonical.normalizeWizardPayload({ medical_diagnosis: ['knee_oa'] });
  const aliasPayload = canonical.normalizeWizardPayload({ medical_diagnosis: ['osteoarthritis'] });

  const weightsBaseline = plan.buildDynamicCategoryWeights(pool, { medical_diagnosis: [] }, baselineCtx);
  const weightsKneeOa = plan.buildDynamicCategoryWeights(pool, kneeOaPayload, plan.safeBuildUserContext(kneeOaPayload));
  const weightsAlias = plan.buildDynamicCategoryWeights(pool, aliasPayload, plan.safeBuildUserContext(aliasPayload));

  assert.equal(weightsKneeOa.glute_activation > weightsBaseline.glute_activation, true);
  assert.equal(weightsKneeOa.hip_extension > weightsBaseline.hip_extension, true);
  assert.equal(weightsKneeOa.conditioning_cardio < weightsBaseline.conditioning_cardio, true);

  assert.deepEqual(weightsKneeOa, weightsAlias);
});


test('medical screening normalization includes explicit booleans for each field', () => {
  const payload = canonical.normalizeWizardPayload({
    exercise_medical_clearance: {
      cvd: true,
      renal: true
    }
  });

  for (const field of canonical.CANONICAL.exercise_medical_clearance_fields) {
    assert.equal(typeof payload.exercise_medical_clearance[field], 'boolean', `field ${field} should be boolean`);
  }

  assert.equal(payload.exercise_medical_clearance.cvd, true);
  assert.equal(payload.exercise_medical_clearance.renal, true);
  assert.equal(payload.exercise_medical_clearance.metabolic, false);
  assert.equal(payload.exercise_medical_clearance.none, false);
});

test('current activity status normalization keeps only canonical values', () => {
  const payload = canonical.normalizeWizardPayload({
    current_activity_status: 'regular_vigorous'
  });
  assert.equal(payload.current_activity_status, 'regular_vigorous');

  const invalid = canonical.normalizeWizardPayload({
    current_activity_status: 'sometimes_active'
  });
  assert.equal(invalid.current_activity_status, '');
});



test('medical screening normalization lets a symptom win over none and never infers none', () => {
  const explicitNone = canonical.normalizeWizardPayload({
    exercise_medical_clearance: {
      none: true,
      cvd: true
    }
  });

  assert.equal(explicitNone.exercise_medical_clearance.none, false);
  assert.equal(explicitNone.exercise_medical_clearance.cvd, true);

  const allNegative = canonical.normalizeWizardPayload({
    exercise_medical_clearance: {
      cvd: false,
      metabolic: false,
      renal: false,
      chest_pain_exertional: false,
      syncope_exertional: false,
      dyspnea_disproportionate: false,
      recent_cardiac_event: false,
      uncontrolled_hypertension: false
    }
  });

  assert.equal(allNegative.exercise_medical_clearance.none, false);
});


test('API blocks high-intensity intent with positive medical screening', async () => {
  const result = await plan.handler(makeEvent({
    primary_goal: 'fat_loss',
    session_component_weights: ['conditioning'],
    current_activity_status: 'regular_moderate',
    exercise_medical_clearance: {
      cvd: true,
      metabolic: false,
      renal: false,
      chest_pain_exertional: false,
      syncope_exertional: false,
      dyspnea_disproportionate: false,
      recent_cardiac_event: false,
      uncontrolled_hypertension: false
    }
  }));

  assert.equal(result.statusCode, 422);
  const parsedBody = JSON.parse(result.body);
  assert.equal(parsedBody.error, 'MEDICAL_SCREENING_HIGH_INTENSITY_BLOCK');
});

test('API hard-stops for exertional red-flag symptoms regardless of intent', async () => {
  const result = await plan.handler(makeEvent({
    primary_goal: 'mobility',
    current_activity_status: 'regular_moderate',
    exercise_medical_clearance: {
      cvd: false,
      metabolic: false,
      renal: false,
      chest_pain_exertional: true,
      syncope_exertional: false,
      dyspnea_disproportionate: false,
      recent_cardiac_event: false,
      uncontrolled_hypertension: false
    }
  }));

  assert.equal(result.statusCode, 422);
  const parsedBody = JSON.parse(result.body);
  assert.equal(parsedBody.error, 'MEDICAL_SCREENING_HARD_STOP');
});

test('API blocks non-cautious flow for conditional medical screening', async () => {
  const result = await plan.handler(makeEvent({
    primary_goal: 'strength',
    current_activity_status: 'regular_moderate',
    exercise_medical_clearance: {
      cvd: true,
      metabolic: false,
      renal: false,
      chest_pain_exertional: false,
      syncope_exertional: false,
      dyspnea_disproportionate: false,
      recent_cardiac_event: false,
      uncontrolled_hypertension: false
    }
  }));

  assert.equal(result.statusCode, 422);
  const parsedBody = JSON.parse(result.body);
  assert.equal(parsedBody.error, 'MEDICAL_SCREENING_CONDITIONAL_REQUIRES_CAUTIOUS_FLOW');
});

test('API validates current activity status as required wizard field', async () => {
  const result = await plan.handler(makeEvent({
    primary_goal: 'mobility',
    exercise_medical_clearance: {
      cvd: false,
      metabolic: false,
      renal: false,
      chest_pain_exertional: false,
      syncope_exertional: false,
      dyspnea_disproportionate: false,
      recent_cardiac_event: false,
      uncontrolled_hypertension: false
    }
  }));

  assert.equal(result.statusCode, 422);
  const parsedBody = JSON.parse(result.body);
  assert.equal(parsedBody.error, 'MISSING_CURRENT_ACTIVITY_STATUS');
});

test('API validates missing medical screening answers before generation', async () => {
  const result = await plan.handler(makeEvent({
    primary_goal: 'mobility'
  }));

  assert.equal(result.statusCode, 422);
  const parsedBody = JSON.parse(result.body);
  assert.equal(parsedBody.error, 'MISSING_MEDICAL_SCREENING_ANSWER');
});

test('helpers detect high-intensity intent and positive screening flags', () => {
  assert.equal(plan.isHighIntensityIntent({ primary_goal: 'fat_loss' }), true);
  assert.equal(plan.isHighIntensityIntent({ session_component_weights: ['conditioning'] }), true);
  assert.equal(plan.isHighIntensityIntent({ focus_locations: ['metabolic'] }), true);
  assert.equal(plan.isHighIntensityIntent({ primary_goal: 'mobility' }), false);

  assert.equal(plan.hasPositiveMedicalScreening({ cvd: true }), true);
  assert.equal(plan.hasPositiveMedicalScreening({ cvd: false, metabolic: false }), false);

  assert.equal(plan.hasHardStopMedicalScreening({ chest_pain_exertional: true }), true);
  assert.equal(plan.hasHardStopMedicalScreening({ cvd: true }), false);
  assert.equal(plan.hasConditionalMedicalScreening({ cvd: true }), true);
  assert.equal(plan.hasConditionalMedicalScreening({ chest_pain_exertional: true }), false);
  assert.equal(plan.isActivityInsufficientForHighIntensity({ current_activity_status: 'inactive' }), true);
  assert.equal(plan.isActivityInsufficientForHighIntensity({ current_activity_status: 'regular_moderate' }), false);
  assert.equal(plan.isCautiousOnlyIntent({ primary_goal: 'mobility' }), true);
  assert.equal(plan.isCautiousOnlyIntent({ primary_goal: 'fat_loss' }), false);
});

test('frontend diagnosis step renders only approved diagnoses, independent from pain locations map', () => {
  const wizardSource = fs.readFileSync(path.resolve(__dirname, '..', 'ui', 'wizard.js'), 'utf8');

  assert.doesNotMatch(wizardSource, /diagnosisTriggerMap/, 'pain-location diagnosis filtering should be removed');
  assert.match(
    wizardSource,
    /MEDICAL_DIAGNOSIS_OPTIONS\.filter\(\(opt\) => APPROVED_DIAGNOSES\.has\(opt\.val\) \|\| savedDiagnoses\.has\(opt\.val\)\)/,
    'diagnoses without approved rules stay hidden'
  );
  // Zapisane wcześniej urazy więzadeł zostają, bo mają reguły chroniące kolano. Pozostałe ukryte zamieniamy na „inne”.
  assert.match(wizardSource, /KEPT_WHEN_SAVED = new Set\(\['acl_rehab', 'mcl_rehab', 'lcl_rehab'\]\)/);
  assert.match(wizardSource, /savedDiagnoses = new Set\(normalizeSavedDiagnoses\(/, 'raw saved values never reach the list');
});


test('wizard never assumes a negative medical answer and asks again on reopen', () => {
  const wizardSource = fs.readFileSync(path.resolve(__dirname, '..', 'ui', 'wizard.js'), 'utf8');
  assert.match(wizardSource, /function normalizeMedicalScreeningState\(source = \{\}\)/);
  assert.match(wizardSource, /out\.none = raw\.none === true && !hasPositive;/);
  assert.match(wizardSource, /exercise_medical_clearance: getSavedCardiometabolicConditions\(saved\.exercise_medical_clearance\)/);
  assert.match(wizardSource, /red_flags: \[\],/);
});
