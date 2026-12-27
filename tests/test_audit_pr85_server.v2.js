'use strict';

// Regresje z audytu PR #85 (R2, R3, R5, R6, R7, R8).
const test = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, call, wizard, planExercises } = require('./_clinical_harness.js');

const NO_FLAGS = { stiffness_increased: false, swelling: false, night_pain: false, neuro_red_flags: false };
const painFeedback = (after) => ({
    type: 'pain_monitoring', schema_version: 1, baseline_nprs: 3, during: { max_nprs: 2 }, ...(after ? { after24h: after } : {})
});
const GREEN = { response: 'same', max_nprs: 3, delta_vs_baseline: 0, ...NO_FLAGS };
const greenSession = (day) => ({ session_id: day, completed_at: `2026-12-0${day}T10:00:00.000Z`, session_data: { feedback: painFeedback(GREEN), sessionLog: [] } });
const legacyWizard = () => {
    const { screening_version, health_data_consent, age_group, health_conditions, clinician_clearance, ...legacy } = wizard();
    return legacy;
};

test('R2: symptoms are kept whatever the answer about pain', async () => {
    for (const response of ['better', 'same']) {
        resetDb({ settings: { wizardData: wizard() }, sessions: [{ ...greenSession(1), session_data: { feedback: painFeedback() } }] });
        const neuro = await call('patch-session-feedback', { sessionId: 1, response, neuro_red_flags: true, swelling: true });
        assert.equal(neuro.body.painStatus, 'red', response);
        assert.equal(neuro.body.safety_block.level, 'immediate');
        const { after24h } = db.sessions[0].session_data.feedback;
        assert.equal(after24h.neuro_red_flags, true);
        assert.equal(after24h.swelling, true);

        resetDb({ settings: { wizardData: wizard() }, sessions: [{ ...greenSession(1), session_data: { feedback: painFeedback() } }] });
        assert.equal((await call('patch-session-feedback', { sessionId: 1, response, night_pain: true })).body.painStatus, 'amber');
    }
});

const TWISTING = { trigger_movements: ['bending_forward', 'twisting'] };
const FORBIDDEN_PROFILES = ['lumbar_flexion_loaded', 'lumbar_rotation_loaded'];
const { byId } = require('./_clinical_harness.js');
const hasForbidden = (plan) => planExercises(plan).some((ex) => FORBIDDEN_PROFILES.includes(byId[ex.id].spine_motion_profile));

test('without pain before training the next-day answer is compared with the pain during it', async () => {
    const feedback = { type: 'pain_monitoring', schema_version: 1, during: { max_nprs: 4 } };
    resetDb({ settings: { wizardData: wizard() }, sessions: [{ ...greenSession(1), session_data: { feedback } }] });
    const res = await call('patch-session-feedback', { sessionId: 1, response: 'worse', max_nprs: 5 });
    assert.equal(res.body.painStatus, 'amber');
    assert.equal(db.sessions[0].session_data.feedback.after24h.delta_vs_baseline, 1);
});

test('R3: green sessions from before new pain answers do not lift the newly reported directions', async () => {
    const sessions = [greenSession(1), greenSession(2), greenSession(3)];
    for (let i = 0; i < 10; i++) {
        resetDb({ settings: { wizardData: wizard() }, sessions });
        const { body } = await call('generate-plan', wizard(TWISTING));
        assert.equal(body.plan.meta.greenStreak, 0);
        assert.equal(hasForbidden(body.plan), false);
    }
    // Zwykłe odświeżenie nie jest nową ankietą, a zapis ustawień nie kasuje daty odpowiedzi.
    const answeredAt = db.settings.pain_answers_at;
    await call('save-settings', { ttsEnabled: false }, 'PUT');
    const refreshed = await call('generate-plan', wizard(TWISTING));
    assert.equal(db.settings.pain_answers_at, answeredAt);
    assert.equal(refreshed.body.plan.meta.greenStreak, 0);
    const library = await call('get-app-content', {}, 'GET');
    assert.equal(library.body.exercises.woodChop.isAllowed, false, 'the atlas follows the same rule');

    // Ta sama odpowiedź podana w kolejnej ankiecie też zaczyna liczenie od nowa.
    resetDb({ settings: { wizardData: wizard(TWISTING), pain_answers_at: '2026-11-01T00:00:00.000Z' }, sessions });
    assert.equal((await call('generate-plan', wizard(TWISTING))).body.plan.meta.greenStreak, 3, 'sessions after the answers still count');
    assert.equal((await call('generate-plan', wizard({ ...TWISTING, wizard_completed_at: '2026-12-10T10:00:00.000Z' }))).body.plan.meta.greenStreak, 0);
});

test('R5: consent needs the current version and gets the server time', async () => {
    for (const consent of [{ version: 333, accepted_at: 'abc' }, { version: 333, accepted_at: '2026-12-01T10:00:00.000Z' }, { version: 1, accepted_at: 'abc' }, { version: 1 }, true]) {
        resetDb();
        const res = await call('generate-plan', wizard({ health_data_consent: consent }));
        assert.equal(res.body.error, 'MISSING_HEALTH_DATA_CONSENT', JSON.stringify(consent));
        assert.equal(db.settings, undefined);
    }
    resetDb();
    const before = Date.now();
    const { body } = await call('generate-plan', wizard({ health_data_consent: { version: 1, accepted_at: '2020-01-01T00:00:00.000Z' } }));
    const { accepted_at } = db.settings.wizardData.health_data_consent;
    assert.ok(Date.parse(accepted_at) >= before);
    assert.equal(body.plan.meta.health_data_consent.accepted_at, accepted_at);
    await call('generate-plan', wizard({ health_data_consent: { version: 1, accepted_at: '2021-01-01T00:00:00.000Z' } }));
    assert.equal(db.settings.wizardData.health_data_consent.accepted_at, accepted_at, 'a refresh keeps the first date');
});

test('R6: the first save of a session refuses next-day data and leaves room for the real answer', async () => {
    const body = { planId: 'p', startedAt: '2026-12-10T10:00:00.000Z', completedAt: '2026-12-10T10:30:00.000Z', sessionLog: [] };
    resetDb({ settings: { wizardData: wizard() } });
    const forged = await call('save-session', { ...body, feedback: painFeedback({ ...GREEN, delta_vs_baseline: -9, neuro_red_flags: true }) });
    assert.equal(forged.status, 400);
    assert.equal(db.sessions.length, 0);

    assert.equal((await call('save-session', { ...body, feedback: painFeedback() })).status, 201);
    const answer = await call('patch-session-feedback', { sessionId: 1, response: 'worse', max_nprs: 5, neuro_red_flags: true });
    assert.equal(answer.body.safety_block.level, 'immediate');
});

test('R7: a stale device changes preferences only, never the questionnaire or another plan', async () => {
    const stored = { wizardData: wizard(), dynamicPlanData: { id: 'new', days: [{ date: 'a' }] }, onboardingCompleted: true, phase_manager: { a: 1 }, pain_answers_at: '2026-12-01T00:00:00.000Z' };
    resetDb({ settings: structuredClone(stored) });
    const stale = { wizardData: { ...legacyWizard(), schedule_pattern: [1, 3] }, dynamicPlanData: { id: 'old', days: [] }, onboardingCompleted: false, phase_manager: null, pain_answers_at: null, secondsPerRep: 8, ttsEnabled: false, unknown: 1 };
    assert.equal((await call('save-settings', stale, 'PUT')).status, 200);
    const { safety_block, secondsPerRep, ttsEnabled, wizardData, ...rest } = db.settings;
    assert.equal(safety_block, null);
    assert.equal(secondsPerRep, 8);
    assert.equal(ttsEnabled, false);
    assert.deepEqual(wizardData, { ...stored.wizardData, schedule_pattern: [1, 3] });
    const { wizardData: _, ...storedRest } = stored;
    assert.deepEqual(rest, storedRest);
    assert.equal((await call('generate-plan', legacyWizard())).body.error, 'SCREENING_UPDATE_REQUIRED');

    // Ręczna zmiana dnia w bieżącym planie nadal działa.
    await call('save-settings', { dynamicPlanData: { id: 'new', days: [{ date: 'a', type: 'rest' }] } }, 'PUT');
    assert.equal(db.settings.dynamicPlanData.days[0].type, 'rest');
});

test('R7: settings saved before the questionnaire do not create a legacy profile', async () => {
    resetDb();
    await call('save-settings', { wizardData: legacyWizard(), dynamicPlanData: { id: 'x' }, onboardingCompleted: true, secondsPerRep: 5 }, 'PUT');
    assert.deepEqual(db.settings, { secondsPerRep: 5, safety_block: null });
    assert.equal((await call('generate-plan', legacyWizard())).body.error, 'SCREENING_UPDATE_REQUIRED');
});

test('R8: deleting the account covers every table with user data', async () => {
    resetDb({ settings: {} });
    assert.equal((await call('delete-user-data', {}, 'DELETE')).status, 200);
    const tables = db.writes.map(({ q }) => q.match(/^DELETE FROM (\w+)/)?.[1]);
    for (const table of ['training_sessions', 'user_settings', 'user_exercise_blacklist', 'user_exercise_preferences', 'user_exercise_stats', 'user_plan_overrides', 'user_integrations', 'users']) {
        assert.ok(tables.includes(table), table);
    }
    assert.equal(tables.at(-1), 'users');
});
