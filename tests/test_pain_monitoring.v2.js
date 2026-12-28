'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, call, fn, wizard, planExercises, byId, EXERCISES } = require('./_clinical_harness.js');

const { analyzePainResponse, evaluateSessionPain } = fn('_pain-monitoring.js');
const { applyMicroLoading, inferMissingSessionData } = fn('_amps-engine.js');
const phaseManager = fn('_phase-manager.js');

const NO_FLAGS = { stiffness_increased: false, swelling: false, night_pain: false, neuro_red_flags: false };
const feedback = (during, after) => ({
    type: 'pain_monitoring', schema_version: 1, baseline_nprs: 3, during: { max_nprs: during },
    ...(after ? { after24h: { response: 'same', max_nprs: 3, delta_vs_baseline: 0, ...NO_FLAGS, ...after } } : {})
});
const session = (id, fb, logs = []) => ({ session_id: id, completed_at: `2026-12-0${id}T10:00:00.000Z`, session_data: { feedback: fb, sessionLog: logs } });

test('session status: the pain reported after training is enough, no rating is unknown', () => {
    assert.equal(evaluateSessionPain(null).status, 'unknown');
    assert.equal(evaluateSessionPain(feedback(2)).status, 'green');
    assert.equal(evaluateSessionPain({ type: 'pain_monitoring' }).status, 'unknown');
    assert.equal(evaluateSessionPain(feedback(2, {})).status, 'green');
    assert.equal(evaluateSessionPain(feedback(6)).status, 'amber');
    assert.equal(evaluateSessionPain(feedback(8)).status, 'red');
    assert.equal(evaluateSessionPain(feedback(2, { response: 'worse', delta_vs_baseline: 1 })).status, 'amber');
    assert.equal(evaluateSessionPain(feedback(2, { neuro_red_flags: true })).status, 'red');
});

test('green streak skips unanswered sessions and ends on the first painful one', () => {
    const green = { feedback: feedback(1, {}) };
    assert.equal(analyzePainResponse([green, green, green]).greenStreak, 3);
    const unanswered = { feedback: undefined };
    const painful = { feedback: feedback(6) };
    assert.equal(analyzePainResponse([green, unanswered, green, unanswered, green]).greenStreak, 3, 'sessions without a rating are skipped');
    assert.equal(analyzePainResponse([green, painful, green]).greenStreak, 1);
    assert.equal(analyzePainResponse([unanswered, green]).painStatus, 'unknown', 'an old green answer is not repeated');
    assert.equal(analyzePainResponse([unanswered, painful, green]).painStatus, 'amber', 'a warning lasts until a green answer');
    assert.equal(analyzePainResponse([unanswered, { feedback: feedback(8) }]).painStatus, 'red');
    assert.equal(analyzePainResponse([green, painful]).painStatus, 'green');
    const worse = { feedback: feedback(1, { response: 'worse', delta_vs_baseline: 2 }) };
    assert.equal(analyzePainResponse([worse, worse, green]).directionalNegative24hCount, 2);
});

test('sets: no rating changes nothing, explicit easy needs green status, pain reduces', () => {
    assert.equal(applyMicroLoading(3, { status: 'completed', rating: 'good', inferred: true, rir: 2 }, { painStatus: 'green' }), 3);
    assert.equal(applyMicroLoading(3, { status: 'completed', rating: 'good', rir: 3 }, { painStatus: 'green' }), 3);
    assert.equal(applyMicroLoading(3, { status: 'completed', difficultyDeviation: 'easy' }, { painStatus: 'unknown' }), 3);
    assert.equal(applyMicroLoading(3, { status: 'completed', difficultyDeviation: 'easy' }, { painStatus: 'green' }), 4);
    assert.equal(applyMicroLoading(3, { status: 'completed', rating: 'hard' }), 2);
    assert.equal(applyMicroLoading(3, { status: 'stopped_pain' }), 2);
    assert.equal(applyMicroLoading(1, { status: 'stopped_pain' }), 1);
});

test('fast tempo is not treated as an easy set and a painful stop is left as reported', () => {
    const [fast, stopped] = inferMissingSessionData([
        { status: 'completed', exerciseId: 'a', reps_or_time: '10', duration: 10 },
        { status: 'stopped_pain', exerciseId: 'b', reps_or_time: '10', duration: 5 }
    ]);
    assert.equal(fast.rir, 2);
    assert.equal(fast.inferred, true);
    assert.deepEqual(stopped, { status: 'stopped_pain', exerciseId: 'b', reps_or_time: '10', duration: 5 });
});

const saveBody = (overrides = {}) => ({
    planId: 'p1', startedAt: '2026-12-10T10:00:00.000Z', completedAt: '2026-12-10T10:30:00.000Z', sessionLog: [], ...overrides
});

test('a set stopped because of pain leads to a micro_dose, even without any rating', async () => {
    const ex = EXERCISES.find((item) => item.category_id === 'core_stability');
    resetDb({ settings: { wizardData: wizard() } });
    const res = await call('save-session', saveBody({
        feedback: feedback(4),
        sessionLog: [{ exerciseId: ex.id, name: ex.name, status: 'stopped_pain', currentSet: 1, totalSets: 3, reps_or_time: '10' }]
    }));
    assert.equal(res.status, 201);
    assert.equal(res.body.adaptation.type, 'micro_dose');
    assert.equal(db.sessions[0].session_data.feedback.during.max_nprs, 4);
});

test('evolution through save-session: two easy sessions and a green last status', async () => {
    const ex = EXERCISES.find((item) => item.next_progression_id && byId[item.next_progression_id]);
    const easy = [{ exerciseId: ex.id, name: ex.name, status: 'completed', difficultyDeviation: 'easy', reps_or_time: '10', duration: 60 }];
    const run = async (previous, current = feedback(1)) => {
        resetDb({ settings: { wizardData: wizard() }, sessions: previous });
        return (await call('save-session', saveBody({ feedback: current, sessionLog: easy }))).body.adaptation?.type || null;
    };
    assert.equal(await run([]), null);
    assert.equal(await run([session(1, undefined, easy)]), null, 'no pain rating before');
    assert.equal(await run([session(1, feedback(1, {}), easy)], feedback(7)), null, 'pain during this session');
    assert.equal(await run([session(1, feedback(1), easy)]), 'evolution');
});

test('next-day answer: the server computes the difference and stores it on the real session', async () => {
    const settings = { wizardData: wizard(), phase_manager: { rom_profile: { knee_flexion: { current_limit: 60, max_limit: 135, step: 15, consecutive_clean_sessions: 2, required_clean_sessions: 3 } } } };
    resetDb({ settings, sessions: [session(1, feedback(3))] });
    const same = await call('patch-session-feedback', { sessionId: 1, response: 'same' });
    assert.equal(same.body.painStatus, 'green');
    assert.equal(db.sessions[0].session_data.feedback.after24h.delta_vs_baseline, 0);
    assert.equal(db.settings.phase_manager.rom_profile.knee_flexion.current_limit, 75, 'range grows after three clean sessions');
    assert.equal((await call('patch-session-feedback', { sessionId: 1, response: 'same' })).status, 409);

    resetDb({ settings, sessions: [session(1, feedback(3))] });
    const worse = await call('patch-session-feedback', { sessionId: 1, response: 'worse', max_nprs: 7, delta_vs_baseline: -5 });
    assert.equal(worse.body.painStatus, 'red', 'difference of 4 computed on the server');
});

test('next-day answer: neurological symptoms block training, invalid input is refused', async () => {
    resetDb({ settings: { wizardData: wizard() }, sessions: [session(1, feedback(3))] });
    const res = await call('patch-session-feedback', { sessionId: 1, response: 'worse', max_nprs: 5, neuro_red_flags: true });
    assert.equal(res.body.safety_block.level, 'immediate');
    assert.equal(db.settings.safety_block.level, 'immediate');

    resetDb({ settings: {}, sessions: [session(1, feedback(3)), session(2, undefined)] });
    assert.equal((await call('patch-session-feedback', { sessionId: 1, response: 'worse' })).status, 400, 'worse needs a number');
    assert.equal((await call('patch-session-feedback', { sessionId: 1, response: 'ok' })).status, 400);
    assert.equal((await call('patch-session-feedback', { sessionId: 2, response: 'same' })).status, 400);
    assert.equal((await call('patch-session-feedback', { sessionId: 9, response: 'same' })).status, 404);
});

test('red or amber status lowers the load and changes the phase of the next plan', async () => {
    const phaseAfter = async (fb) => {
        resetDb({ settings: { wizardData: wizard() }, sessions: [session(1, fb)] });
        const res = await call('generate-plan', wizard());
        return res.body.plan.meta.currentPhase;
    };
    assert.equal(await phaseAfter(feedback(8)), 'rehab');
    assert.equal(await phaseAfter(feedback(6)), 'deload');
    assert.equal(await phaseAfter(feedback(2)), 'control');
});

test('after a flare-up the next sessions are capped at 20 minutes and never longer than after a mild warning', async () => {
    const longest = async (fb) => {
        resetDb({ settings: { wizardData: wizard() }, sessions: [session(1, fb)] });
        const { body } = await call('generate-plan', wizard({ target_session_duration_min: 60 }));
        assert.ok(body.phaseManager.override.mode, 'the browser needs the current phase');
        return Math.max(...body.plan.days.map((day) => day.estimatedDurationMin || 0));
    };
    for (let i = 0; i < 5; i++) {
        const afterFlare = await longest(feedback(2, { response: 'worse', max_nprs: 9, delta_vs_baseline: 6 }));
        assert.ok(afterFlare > 0 && afterFlare <= 21, `${afterFlare} min`);
    }
});

test('phase advances on green status, not on the number of sessions alone', () => {
    const context = { exercise_experience: 'regular' };
    const stateWith = (sessions) => {
        const state = phaseManager.initializePhaseState('pain_relief', context);
        state.current_phase_stats.sessions_completed = sessions - 1;
        return state;
    };
    const target = stateWith(1).current_phase_stats.target_sessions;
    const advance = (sessions, progress) => phaseManager.updatePhaseStateAfterSession(stateWith(sessions), 'control', context, progress);

    assert.equal(advance(target, { painStatus: 'green', greenStreak: 3 }).transition, 'target_reached');
    assert.equal(advance(Math.ceil(target / 2), { painStatus: 'green', greenStreak: 3 }).transition, 'criteria_met');
    assert.equal(advance(3, { painStatus: 'green', greenStreak: 3 }).transition, null, 'too early');
    assert.equal(advance(target, { painStatus: 'green', greenStreak: 3, hasRecentHard: true }).transition, null);
    for (const painStatus of ['amber', 'red', 'unknown']) {
        const { newState, transition } = advance(target, { painStatus, greenStreak: 0 });
        assert.equal(transition, null, painStatus);
        assert.ok(newState.current_phase_stats.target_sessions > target, 'phase is extended, so a plan can still be built');
    }
});

test('lighter mode after pain never leaves the user with an empty week', async () => {
    resetDb({ settings: { wizardData: wizard() }, sessions: [session(1, feedback(6))] });
    await call('generate-plan', wizard());
    assert.equal(db.settings.phase_manager.override.mode, 'deload');
    db.settings.phase_manager.override.stats.sessions_completed = 9;
    const { body } = await call('generate-plan', wizard());
    assert.equal(body.plan.days.filter((day) => day.type === 'workout').length, 7);
});

test('pain reported during a fatigue deload keeps it until a green answer', () => {
    const ctx = { fatigueScore: 10, fatigueThresholdEnter: 80, fatigueThresholdExit: 60, monotony7d: 1, strain7d: 0 };
    let state = phaseManager.initializePhaseState('strength', wizard());
    state = phaseManager.applySuggestedUpdate(state, { mode: 'deload', reason: 'high_fatigue_load' });
    const resolved = phaseManager.resolveActivePhase(state, { ...ctx, painStatus: 'amber' });
    assert.equal(resolved.suggestedUpdate.reason, 'pain_warning_amber');
    state = phaseManager.applySuggestedUpdate(state, resolved.suggestedUpdate);
    state.override.stats.sessions_completed = 2;
    assert.equal(phaseManager.resolveActivePhase(state, { ...ctx, painStatus: 'unknown' }).activePhaseId, 'deload');
    assert.equal(phaseManager.resolveActivePhase(state, { ...ctx, painStatus: 'green' }).isOverride, false);
});

test('knee range is limited only where the position allows it', async () => {
    const knee = wizard({ pain_locations: ['knee'], pain_intensity: 2, equipment_available: ['Exercise mat', 'Chair', 'Bench', 'Step', 'Wall'] });
    const limited = [];
    for (let i = 0; i < 8; i++) {
        resetDb();
        const { body } = await call('generate-plan', knee);
        limited.push(...planExercises(body.plan).filter((ex) => ex.romConstraint));
    }
    assert.ok(limited.length > 0);
    for (const ex of limited) {
        assert.ok(!['quadruped', 'kneeling', 'half_kneeling', 'sitting'].includes(byId[ex.id].position), ex.id);
        assert.match(ex.romConstraint.instruction, /^Kolano: /);
    }
});
