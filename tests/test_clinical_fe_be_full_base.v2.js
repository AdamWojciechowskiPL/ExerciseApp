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
