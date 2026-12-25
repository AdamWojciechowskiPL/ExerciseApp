'use strict';

// Każde ćwiczenie i każdy profil: przeglądarka na danych z get-app-content i serwer muszą dać tę samą decyzję.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { EXERCISES, resetDb, call, fn, wizard, NO_EXERTIONAL_SYMPTOMS } = require('./_clinical_harness.js');

const PROFILES = [
    {},
    { pain_intensity: 8, daily_impact: 3, trigger_movements: ['bending_forward', 'twisting'] },
    { relief_movements: ['bending_backward'], medical_diagnosis: ['disc_herniation'], pain_locations: ['low_back', 'sciatica'] },
    { pain_locations: ['neck'], pain_intensity: 9, daily_impact: 8, physical_restrictions: ['no_twisting', 'no_floor_sitting'] },
    { pain_locations: ['shoulder'], pain_intensity: 5, trigger_movements: ['bending_backward'] },
    { pain_locations: ['knee'], medical_diagnosis: ['chondromalacia'], physical_restrictions: ['no_deep_squat', 'no_kneeling'] },
    { pain_locations: ['knee'], medical_diagnosis: ['knee_oa'], pain_intensity: 8, daily_impact: 8 },
    { pain_locations: ['calf', 'thigh'], medical_diagnosis: ['acl_rehab'] },
    { exercise_medical_clearance: { ...NO_EXERTIONAL_SYMPTOMS, cvd: true }, equipment_available: ['mata', 'Chair'] },
    { health_conditions: ['osteoporosis', 'anticoagulants'], physical_restrictions: ['foot_injury', 'no_high_impact'] },
    { health_conditions: ['pregnancy_postpartum', 'recent_surgery_12w'], exercise_experience: 'none' }
];

test('the browser and the server take the same decision for every exercise and profile', async () => {
    const fe = await import(pathToFileURL(path.resolve(__dirname, '..', 'clinicalEngine.js')).href);
    const be = fn('_clinical-rule-engine.js');
    const { normalizeExerciseRow } = fn('generate-plan.js');

    for (const [index, overrides] of PROFILES.entries()) {
        const data = wizard(overrides);
        resetDb({ settings: { wizardData: data } });
        const { body: content } = await call('get-app-content', {}, 'GET');
        const feCtx = fe.buildClinicalContext(data);
        const beCtx = be.buildUserContext(data);

        for (const row of EXERCISES) {
            const server = be.checkExerciseAvailability(normalizeExerciseRow(row), beCtx);
            const item = content.exercises[row.id];
            const label = `profile ${index}, ${row.id}`;
            assert.deepEqual(fe.checkExerciseAvailability({ id: row.id, ...item }, feCtx), server, label);
            assert.equal(item.isAllowed, server.allowed, `${label}: get-app-content`);
        }
    }
});

test('an exercise with empty safety fields is never treated as harmless', async () => {
    const be = fn('_clinical-rule-engine.js');
    const { normalizeExerciseRow } = fn('generate-plan.js');
    const complete = EXERCISES.find((ex) => ex.id === 'gluteBridgeIsometric') || EXERCISES[0];
    const allowed = (gap, overrides) => be.checkExerciseAvailability(normalizeExerciseRow({ ...complete, ...gap }), be.buildUserContext(wizard(overrides))).allowed;
    const cardiac = { exercise_medical_clearance: { ...NO_EXERTIONAL_SYMPTOMS, cvd: true } };

    for (const overrides of [{ trigger_movements: ['bending_forward'] }, { trigger_movements: ['bending_backward'] }, { trigger_movements: ['twisting'] }, { health_conditions: ['osteoporosis'] }, { physical_restrictions: ['no_twisting'] }]) {
        assert.equal(allowed({}, overrides), true, JSON.stringify(overrides));
        assert.equal(allowed({ spine_motion_profile: null }, overrides), false, JSON.stringify(overrides));
        assert.equal(allowed({ spine_motion_profile: 'literowka' }, overrides), false, JSON.stringify(overrides));
    }
    assert.equal(allowed({}, cardiac), true);
    assert.equal(allowed({ metabolic_intensity: null }, cardiac), false);
    assert.equal(allowed({ spine_motion_profile: null, metabolic_intensity: null, overhead_required: null }, {}), true, 'no matching risk, no block');
});

test('exercises that bend the spine both ways are blocked in both directions', () => {
    const be = fn('_clinical-rule-engine.js');
    const { normalizeExerciseRow } = fn('generate-plan.js');
    for (const id of ['yogaCatCow', 'seatedCatCowBreathingStretch']) {
        const row = normalizeExerciseRow(EXERCISES.find((ex) => ex.id === id));
        for (const trigger of ['bending_forward', 'bending_backward']) {
            const ctx = be.buildUserContext(wizard({ trigger_movements: [trigger] }));
            assert.equal(be.checkExerciseAvailability(row, ctx).allowed, false, `${id}, ${trigger}`);
        }
    }
});
