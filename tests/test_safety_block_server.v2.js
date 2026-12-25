'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, call, wizard, NO_EXERTIONAL_SYMPTOMS } = require('./_clinical_harness.js');

const OLD_PLAN = { id: 'old-plan', days: [] };

function legacyWizard(overrides = {}) {
    const { screening_version, health_data_consent, age_group, health_conditions, clinician_clearance, ...legacy } = wizard(overrides);
    return legacy;
}

test('every red flag stores a block with its level and keeps the old plan in the database', async () => {
    const expected = { cauda_equina_symptoms: 'immediate', infection_risk_significant: 'urgent', unexplained_weight_loss: 'planned' };
    for (const [flag, level] of Object.entries(expected)) {
        resetDb({ settings: { dynamicPlanData: OLD_PLAN, wizardData: legacyWizard() } });
        const res = await call('generate-plan', wizard({ red_flags: [flag] }));
        assert.equal(res.status, 422);
        assert.equal(res.body.error, 'RED_FLAGS_HARD_STOP');
        assert.equal(res.settings.safety_block.level, level);
        assert.deepEqual(res.settings.safety_block.flags, [flag]);
        assert.deepEqual(res.settings.dynamicPlanData, OLD_PLAN);
    }
});

test('a symptom wins over "none"', async () => {
    resetDb();
    const redFlag = await call('generate-plan', wizard({ red_flags: ['none', 'cauda_equina_symptoms'] }));
    assert.equal(redFlag.body.error, 'RED_FLAGS_HARD_STOP');

    resetDb();
    const exertional = await call('generate-plan', wizard({ exercise_medical_clearance: { ...NO_EXERTIONAL_SYMPTOMS, none: true, chest_pain_exertional: true } }));
    assert.equal(exertional.body.error, 'MEDICAL_SCREENING_HARD_STOP');
    assert.equal(exertional.settings.safety_block.level, 'urgent');
});

test('new questionnaire: each missing safety answer is refused', async () => {
    const cases = {
        MISSING_RED_FLAGS_ANSWER: { red_flags: [] },
        MISSING_MEDICAL_SCREENING_ANSWER: { exercise_medical_clearance: NO_EXERTIONAL_SYMPTOMS },
        MISSING_AGE_GROUP: { age_group: '' },
        MISSING_HEALTH_CONDITIONS_ANSWER: { health_conditions: [] },
        MISSING_HEALTH_DATA_CONSENT: { health_data_consent: null }
    };
    for (const [error, overrides] of Object.entries(cases)) {
        resetDb();
        const res = await call('generate-plan', wizard(overrides));
        assert.equal(res.status, 422, error);
        assert.equal(res.body.error, error);
        assert.equal(db.settings, undefined, 'nothing is stored');
    }
});

test('existing account refreshes its plan with the old payload, a new account cannot', async () => {
    resetDb({ settings: { wizardData: legacyWizard() } });
    assert.equal((await call('generate-plan', legacyWizard())).status, 200);

    resetDb();
    const fresh = await call('generate-plan', legacyWizard());
    assert.equal(fresh.status, 422);
    assert.equal(fresh.body.error, 'SCREENING_UPDATE_REQUIRED');

    resetDb({ settings: { wizardData: wizard() } });
    assert.equal((await call('generate-plan', legacyWizard())).body.error, 'SCREENING_UPDATE_REQUIRED');
});

test('active block is lifted only by clean answers together with a doctor assessment', async () => {
    const block = { level: 'immediate', flags: ['cauda_equina_symptoms'], created_at: '2026-12-01T10:00:00.000Z' };

    resetDb({ settings: { wizardData: legacyWizard(), safety_block: block } });
    assert.equal((await call('generate-plan', legacyWizard())).body.error, 'SAFETY_BLOCK_ACTIVE');
    assert.equal((await call('generate-plan', wizard())).body.error, 'SAFETY_BLOCK_ACTIVE');
    assert.deepEqual(db.settings.safety_block, block);

    const staleConsent = wizard({ clinician_clearance: true, cleared_block_created_at: '2026-11-01T10:00:00.000Z' });
    assert.equal((await call('generate-plan', staleConsent)).body.error, 'SAFETY_BLOCK_ACTIVE', 'consent for another block');

    const cleared = await call('generate-plan', wizard({ clinician_clearance: true, cleared_block_created_at: block.created_at }));
    assert.equal(cleared.status, 200);
    assert.equal(cleared.settings.safety_block, null);

    const stillSymptomatic = await call('generate-plan', wizard({ clinician_clearance: true, red_flags: ['cauda_equina_symptoms'] }));
    assert.equal(stillSymptomatic.status, 422);
});

test('pregnancy, recent surgery and inactive cardiometabolic disease need a doctor clearance', async () => {
    const cases = [
        { health_conditions: ['pregnancy_postpartum'] },
        { health_conditions: ['recent_surgery_12w'] },
        { exercise_medical_clearance: { ...NO_EXERTIONAL_SYMPTOMS, cvd: true }, current_activity_status: 'inactive' }
    ];
    for (const overrides of cases) {
        resetDb();
        assert.equal((await call('generate-plan', wizard(overrides))).body.error, 'MEDICAL_CLEARANCE_REQUIRED');
        const consent = { clinician_clearance: true, cleared_block_created_at: db.settings.safety_block.created_at };
        assert.equal((await call('generate-plan', wizard({ ...overrides, ...consent }))).status, 200);
    }
    resetDb();
    assert.equal((await call('generate-plan', wizard({ age_group: 'under_18', clinician_clearance: true }))).status, 422, 'adults only');
});

test('save-settings cannot remove a block or phase progress, but can add a block', async () => {
    const block = { level: 'urgent', flags: ['infection_risk_significant'], created_at: '2026-12-01T10:00:00.000Z' };
    const phaseManager = { current_phase_stats: { sessions_completed: 7 } };
    resetDb({ settings: { safety_block: block, phase_manager: phaseManager } });

    await call('save-settings', { ttsEnabled: false, safety_block: null }, 'PUT');
    assert.deepEqual(db.settings.safety_block, block);
    assert.deepEqual(db.settings.phase_manager, phaseManager);
    assert.equal(db.settings.ttsEnabled, false);

    await call('save-settings', { raise_safety_block: { level: 'planned', flags: ['cauda_equina_symptoms'], created_at: '2026-12-03T10:00:00.000Z' } }, 'PUT');
    assert.equal(db.settings.safety_block.level, 'immediate', 'level is computed from the flags, not taken from the client');
    assert.deepEqual(db.settings.safety_block.flags.sort(), ['cauda_equina_symptoms', 'infection_risk_significant']);
    assert.equal(db.settings.safety_block.created_at, '2026-12-03T10:00:00.000Z', 'a consent for the earlier block no longer fits');
    assert.equal(Object.hasOwn(db.settings, 'raise_safety_block'), false);

    resetDb({ settings: { safety_block: null } });
    await call('save-settings', { ttsEnabled: false, safety_block: block }, 'PUT');
    assert.equal(db.settings.safety_block, null, 'a device with an old copy cannot bring back a lifted block');
});

test('generate-plan logs carry neither the user id nor health answers', async () => {
    const lines = [];
    const original = { log: console.log, warn: console.warn };
    console.log = (...args) => lines.push(args.join(' '));
    console.warn = (...args) => lines.push(args.join(' '));
    try {
        resetDb();
        await call('generate-plan', wizard());
        await call('generate-plan', wizard({ red_flags: ['cauda_equina_symptoms'] }));
    } finally { Object.assign(console, original); }
    const plannerLines = lines.filter((line) => line.includes('[PlanGen]')).join('\n');
    assert.doesNotMatch(plannerLines, /test-user|cauda_equina|low_back/);
});

test('a block raised while the plan is being generated survives and withholds the new plan', async () => {
    const block = { level: 'immediate', flags: ['progressive_neuro_deficit'], created_at: '2026-12-01T10:00:00.000Z' };
    resetDb({ settings: { wizardData: wizard(), dynamicPlanData: OLD_PLAN } });
    db.beforeWrite = () => { db.settings = { ...db.settings, safety_block: block }; };
    const res = await call('generate-plan', wizard());
    assert.equal(res.status, 422);
    assert.deepEqual(res.body.safety_block, block);
    assert.deepEqual(db.settings.safety_block, block);
    assert.deepEqual(db.settings.dynamicPlanData, OLD_PLAN);
});

test('no safe exercises: the answer explains what to do', async () => {
    resetDb();
    const res = await call('generate-plan', wizard({ pain_locations: ['knee'], pain_intensity: 8, daily_impact: 8, exercise_experience: 'none' }));
    assert.equal(res.body.error, 'NO_SAFE_EXERCISES');
    assert.match(res.body.message, /fizjoterapeuty/);
});
