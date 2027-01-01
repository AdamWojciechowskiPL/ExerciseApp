'use strict';

// Limity dawki od zapisu treningu do planu, na prawdziwych handlerach i zaślepionej bazie.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_clinical_harness.js');
const core = H.app('shared/dose-limits-core.js');
const { initializePhaseState } = H.fn('_phase-manager.js');

const PLANK = 'plankForearm';
const EASIER = 'forearmPlankKneesDown';
const daysFrom = (n) => new Date(Date.now() + n * 86400000);
const dayOf = (n) => daysFrom(n).toISOString().split('T')[0];
const feedback = (pain) => ({ type: 'pain_monitoring', schema_version: 1, during: { max_nprs: pain } });

const entry = (id, sets, reps, extra = {}) => ({ ...H.byId[id], sets: String(sets), reps_or_time: reps, ...extra });
const makeDay = (n, main, extra = {}) => ({ date: dayOf(n), type: 'workout', intensity: 'normal', dayNumber: n + 1, warmup: [], main, cooldown: [], estimatedDurationMin: 30, ...extra });
const makeSettings = (days) => {
    const wizardData = H.wizard({ pain_locations: [], pain_intensity: 0, daily_impact: 0, primary_goal: 'strength' });
    const phaseManager = initializePhaseState('strength', wizardData);
    Object.assign(phaseManager.current_phase_stats, { phase_id: 'capacity', sessions_completed: 1, target_sessions: 50 });
    return { wizardData, phase_manager: phaseManager, dynamicPlanData: { id: 'rolling-old', days, meta: { currentPhase: 'capacity', isFloorProtected: false } } };
};

const logs = (seconds, { id = PLANK, target = '60 s', ...extra } = {}) => seconds.map((duration, i) => ({
    exerciseId: id, name: H.byId[id].name, status: 'completed', currentSet: i + 1, totalSets: seconds.length, reps_or_time: target, duration, ...extra
}));
const HARD = { difficultyDeviation: 'hard', rating: 'hard', rir: 0 };
const EASY = { difficultyDeviation: 'easy', rating: 'good', rir: 4 };

let sessionNo = 0;
let lastProposals = [];
async function save(sessionLog, { pain = 1, at = -1 + 0.01 * ++sessionNo, startedAt, ...extra } = {}) {
    const response = await H.call('save-session', {
        ...extra, planId: 'p', startedAt: startedAt || daysFrom(at - 0.005).toISOString(), completedAt: daysFrom(at).toISOString(), feedback: feedback(pain), sessionLog
    });
    if (response.body.proposals?.length > 0) lastProposals = response.body.proposals;
    return response;
}
/** Odpowiedź na ostatnie zadane pytanie; question pozwala podmienić trening albo jednostkę. */
const decide = (type, accept, exerciseId = PLANK, question = {}) => {
    const { sessionId = 1, unit = 'sec' } = lastProposals.find((p) => p.type === type && p.exerciseId === exerciseId) || {};
    return H.call('adaptation-decision', { exerciseId, type, sessionId, unit, accept, ...question });
};
const planned = (id, day = 0) => {
    const plan = H.db.settings.dynamicPlanData;
    const ex = [...plan.days[day].warmup, ...plan.days[day].main, ...plan.days[day].cooldown].find((item) => item.id === id);
    return ex && `${ex.sets}x${ex.reps_or_time}`;
};

test('a plank held 60, 60 and 40 s and rated too hard: lighter doses, no easier variant', async () => {
    H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s'), entry('deadBugBasic', 3, '8')]), makeDay(3, [entry(PLANK, 4, '60 s')]), makeDay(-1, [entry(PLANK, 3, '60 s')])]) });
    const { status, body } = await save(logs([60, 60, 40], HARD));
    assert.equal(status, 201);
    assert.deepEqual(body.proposals, []);
    assert.deepEqual(body.limitChanges.map((c) => [c.kind, c.ceiling]), [['hard', { set: 60, total: 140 }]]);
    assert.deepEqual([planned(PLANK, 0), planned(PLANK, 1), planned(PLANK, 2)], ['3x45 s', '3x45 s', '3x60 s'], 'miniony dzień bez zmian');
    assert.equal(planned('deadBugBasic', 0), '3x8');
    assert.notEqual(body.plan.id, 'rolling-old', 'stara kopia z telefonu nie nadpisze planu');
    assert.equal(H.db.overrides.length, 0);
});

test('no planned exercise exceeds its ceiling, also on hard days', async () => {
    // Sufit ma każde ćwiczenie z bazy, więc wynik nie zależy od tego, co wylosuje generator.
    const limitEvents = H.EXERCISES.map((ex, i) => {
        const unit = ex.max_recommended_duration > 0 ? 'sec' : 'reps';
        const set = unit === 'sec' ? [10, 20, 30][i % 3] : [3, 5, 8][i % 3];
        return { exercise_id: ex.id, kind: 'hard', unit, sets: 3, set_value: set, total_value: Math.round(set * [1, 1.6, 2.5, 3][i % 4]), created_at: dayOf(-3) };
    });
    const ceilings = Object.fromEntries(limitEvents.map((event) => [event.exercise_id, core.foldEvents([event])]));
    let capped = 0;
    for (const target of [20, 60]) {
        H.resetDb({ limitEvents });
        const { body } = await H.call('generate-plan', H.wizard({ pain_locations: [], pain_intensity: 0, daily_impact: 0, primary_goal: 'strength', exercise_experience: 'advanced', target_session_duration_min: target }));
        for (const ex of H.planExercises(body.plan)) {
            capped += ex.limitedByCeiling ? 1 : 0;
            assert.equal(core.exceedsCeiling(ex, ceilings[ex.id]), false, `${ex.id}: ${ex.sets}x${ex.reps_or_time}`);
        }
        assert.ok(body.plan.days.filter((day) => day.type === 'workout').every((day) => ['light', 'normal', 'hard'].includes(day.intensity)));
    }
    assert.ok(capped > 0, 'sufit musi coś przyciąć, inaczej test nic nie sprawdza');
});

test('too hard again on the lowered dose: a question, and both answers', async () => {
    const prepare = async () => {
        H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')]), makeDay(2, [entry(PLANK, 3, '60 s'), entry(EASIER, 2, '30 s')])]) });
        await save(logs([60, 60, 40], HARD));
        return save(logs([45, 45, 30], { ...HARD, target: '45 s' }));
    };
    const asked = await prepare();
    assert.deepEqual(asked.body.proposals.map((p) => [p.type, p.exerciseId, p.replacementId]), [['devolution', PLANK, EASIER]]);
    assert.equal(planned(PLANK, 0), '3x35 s', 'sufit spada od razu');

    assert.equal((await decide('devolution', false)).status, 200);
    assert.equal(H.db.overrides.length, 0);
    assert.equal(planned(PLANK, 0), '3x35 s');

    await prepare();
    const accepted = await decide('devolution', true);
    assert.equal(accepted.status, 200);
    assert.deepEqual(H.db.overrides.map((o) => [o.original_exercise_id, o.replacement_exercise_id, o.adjustment_type]), [[PLANK, EASIER, 'devolution']]);
    assert.deepEqual([planned(PLANK, 0), planned(EASIER, 0)], [undefined, '3x30 s'], 'dawka zamiennika mieści się w jego maksimum');
    assert.equal(accepted.body.plan.days[1].main.filter((ex) => ex.id === EASIER).length, 1, 'bez dublowania');
    assert.equal(accepted.body.plan.days[1].main.some((ex) => ex.id === PLANK), false);
});

test('no question when the easier variant is not available', async () => {
    H.resetDb({ blacklist: [EASIER], settings: makeSettings([]) });
    await save(logs([60, 60, 40], HARD));
    const { body } = await save(logs([45, 45, 30], { ...HARD, target: '45 s' }));
    assert.deepEqual(body.proposals, []);
    assert.equal((await decide('devolution', true)).status, 409);
});

test('two successful trainings near the ceiling: a question about raising it', async () => {
    H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')])]) });
    await save(logs([60, 60, 40], HARD));
    assert.deepEqual((await save(logs([45, 45, 45], { target: '45 s' }))).body.proposals, []);
    assert.deepEqual((await save(logs([45, 45, 45], { target: '45 s' }), { pain: 7 })).body.proposals, [], 'trening z bólem się nie liczy');
    assert.equal((await decide('raise', true)).status, 409, 'za wcześnie');
    const { body } = await save(logs([45, 45, 45], { target: '45 s' }));
    assert.deepEqual(body.proposals.map((p) => p.type), ['raise']);

    const raised = await decide('raise', true);
    assert.equal(raised.status, 200);
    assert.equal(planned(PLANK), '3x50 s');
    assert.ok(raised.body.limits[PLANK].sec.ceiling.total >= 150);
    assert.equal((await decide('raise', true)).status, 409, 'powtórzone wysłanie niczego nie zmienia');
});

test('refusing a higher ceiling starts the count again', async () => {
    H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')])]) });
    await save(logs([60, 60, 40], HARD));
    const success = () => save(logs([45, 45, 45], { target: '45 s' }));
    await success();
    await success();
    assert.equal((await decide('raise', false)).status, 200);
    assert.equal(planned(PLANK), '3x45 s');
    // Odmowa ma datę decyzji, więc kolejne treningi muszą być po niej.
    assert.deepEqual((await save(logs([45, 45, 45], { target: '45 s' }), { at: 1 })).body.proposals, []);
    assert.equal((await save(logs([45, 45, 45], { target: '45 s' }), { at: 2 })).body.proposals.length, 1);
});

test('too easy: the next doses are at least the same, but only on ordinary and hard days of the phase', async () => {
    const easy = () => save(logs([40, 40, 40], { ...EASY, target: '40 s' }));
    const days = () => [makeDay(1, [entry(PLANK, 2, '30 s')]), makeDay(2, [entry(PLANK, 2, '30 s')], { intensity: 'light' })];
    H.resetDb({ settings: makeSettings(days()) });
    await easy();
    assert.deepEqual([planned(PLANK, 0), planned(PLANK, 1)], ['3x40 s', '2x30 s']);

    const settings = makeSettings(days());
    settings.dynamicPlanData.meta.currentPhase = 'strength';
    H.resetDb({ settings });
    await easy();
    assert.equal(planned(PLANK, 0), '2x30 s');
});

test('two easy ratings in a row with green pain status: a question about a harder variant', async () => {
    const easy = (pain = 1) => save(logs([30, 30], { ...EASY, id: EASIER, target: '30 s' }), { pain });
    H.resetDb({ settings: makeSettings([makeDay(1, [entry(EASIER, 2, '30 s')])]) });
    assert.deepEqual((await easy()).body.proposals, []);
    assert.deepEqual((await easy(7)).body.proposals, [], 'ból w tym treningu');

    H.resetDb({ settings: makeSettings([makeDay(1, [entry(EASIER, 2, '30 s')])]) });
    await easy();
    assert.deepEqual((await easy()).body.proposals.map((p) => [p.type, p.replacementId]), [['evolution', PLANK]]);
    await decide('evolution', false, EASIER);
    assert.equal((await decide('evolution', true, EASIER)).status, 409, 'po odmowie liczą się nowe oceny');

    H.resetDb({ settings: makeSettings([makeDay(1, [entry(EASIER, 2, '30 s')])]) });
    await easy();
    await easy();
    assert.equal((await decide('evolution', true, EASIER)).status, 200);
    assert.equal((await decide('evolution', true, EASIER)).status, 409, 'ta sama zgoda drugi raz');
    assert.equal(H.db.overrides[0].adjustment_type, 'evolution');
    assert.ok(planned(PLANK, 0));
});

test('sending the same training again changes nothing and returns the saved one', async () => {
    H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')])]) });
    const startedAt = daysFrom(-0.5).toISOString();
    const send = () => save(logs([60, 60, 40], HARD), { startedAt, exerciseRatings: [{ exerciseId: PLANK, action: 'like' }] });
    const first = await send();
    const sessionsInPhase = () => H.db.settings.phase_manager.current_phase_stats.sessions_completed;
    assert.equal(sessionsInPhase(), 2);
    assert.ok(H.db.writes.some(({ q }) => q.includes('user_exercise_preferences')));

    H.db.writes.length = 0;
    const again = await send();
    assert.equal(again.status, 201);
    assert.equal(again.body.sessionId, first.body.sessionId);
    assert.deepEqual([H.db.sessions.length, H.db.limitEvents.length, sessionsInPhase()], [1, 1, 2]);
    assert.deepEqual(H.db.writes.filter(({ q }) => !q.includes('exercise_stats')).map(({ q }) => q), [], 'żadnego ponownego naliczenia');
    assert.deepEqual([again.body.proposals, again.body.limits], [[], first.body.limits]);
    assert.equal(again.body.plan.days[0].main[0].reps_or_time, '45 s', 'telefon i tak dostaje aktualny plan');
});

test('shortened sets never lead to a higher ceiling or a floor nobody performed', async () => {
    H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')])]) });
    await save(logs([60, 60, 40], HARD));
    for (const seconds of [10, 10, 0, 0]) assert.deepEqual((await save(logs([seconds, seconds, seconds], { target: '45 s' }))).body.proposals, []);
    await save(logs([0, 0, 0], { ...EASY, target: '45 s' }));
    assert.equal(H.db.limitEvents.length, 1);

    const { body } = await save(logs([20, 20, 20], { ...EASY, target: '45 s' }));
    assert.deepEqual(body.limits[PLANK].sec.ceiling, { set: 60, total: 140 });
    assert.equal(body.limits[PLANK].sec.floor.total, 60);
});

test('a late answer does not apply to a newer training or another unit', async () => {
    H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')])]) });
    const success = () => save(logs([45, 45, 45], { target: '45 s' }));
    await save(logs([60, 60, 40], HARD));
    await success();
    const [older] = (await success()).body.proposals;
    await success();
    assert.equal((await decide('raise', true, PLANK, { sessionId: older.sessionId })).status, 409);
    assert.equal((await decide('raise', true, PLANK, { unit: 'reps' })).status, 409);
    assert.equal((await decide('raise', true, PLANK, { unit: undefined })).status, 400);
    assert.equal((await decide('raise', true, PLANK, { sessionId: undefined })).status, 400);
    assert.equal(planned(PLANK), '3x45 s');
    assert.equal((await decide('raise', true)).status, 200);

    const [question] = (await save(logs([45, 45, 30], { ...HARD, target: '45 s' }))).body.proposals;
    await save(logs([35, 35, 20], { ...HARD, target: '35 s' }));
    assert.equal((await decide('devolution', true, PLANK, { sessionId: question.sessionId })).status, 409);
    assert.equal(H.db.overrides.length, 0);
});

test('a question about a variant expires after an answer or a manual change of the limits', async () => {
    const ask = async () => {
        H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')])]) });
        await save(logs([60, 60, 40], HARD));
        assert.equal((await save(logs([45, 45, 30], { ...HARD, target: '45 s' }))).body.proposals[0].type, 'devolution');
    };
    const overrideWrites = () => H.db.writes.filter(({ q }) => q.startsWith('INSERT INTO user_plan_overrides')).length;
    const change = (body) => H.call('exercise-limits', { exerciseId: PLANK, ...body });

    await ask();
    const before = H.db.limitEvents.length;
    assert.equal((await decide('devolution', true)).status, 200);
    assert.equal((await decide('devolution', true)).status, 409, 'ta sama zgoda drugi raz');
    assert.deepEqual([overrideWrites(), H.db.limitEvents.length], [1, before + 1]);
    await change({ action: 'restore_variant' });
    assert.equal((await decide('devolution', true)).status, 409, 'spóźniona zgoda nie przywraca cofniętej zamiany');
    assert.equal(H.db.overrides.length, 0);

    await ask();
    assert.equal((await decide('devolution', false)).status, 200);
    assert.equal((await decide('devolution', true)).status, 409, 'po odmowie');

    for (const manual of [{ action: 'clear_ceiling', unit: 'sec' }, { action: 'clear_floor', unit: 'sec' }, { action: 'clear' }, { action: 'set_ceiling', unit: 'sec', set: 30, total: 60 }]) {
        await ask();
        assert.equal((await change(manual)).status, 200);
        assert.equal((await decide('devolution', true)).status, 409, manual.action);
        assert.equal(overrideWrites(), 0);
    }

    await ask();
    await decide('devolution', false);
    // Odpowiedź ma datę decyzji, więc kolejny trening musi być po niej.
    assert.equal((await save(logs([35, 35, 20], { ...HARD, target: '35 s' }), { at: 1 })).body.proposals.length, 1, 'następna taka ocena pyta ponownie');
    assert.equal((await decide('devolution', true)).status, 200);
});

test('a replacement with its own dose also keeps its ceiling', async () => {
    const { replaceInPlan } = H.fn('_plan-patch.js');
    const clinicalState = { userData: { target_session_duration_min: 30 }, ctx: {}, phaseContext: null };
    const own = H.EXERCISES.filter((ex) => ['interval', 'steady', 'amrap'].includes(ex.conditioning_style));
    assert.ok(own.length > 0);
    for (const ex of own) {
        const limits = { [ex.id]: { sec: { ceiling: { set: 20, total: 40 } }, reps: { ceiling: { set: 5, total: 10 } } } };
        const plan = makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')])]).dynamicPlanData;
        replaceInPlan(plan, PLANK, [ex], clinicalState, limits);
        const [inserted] = plan.days[0].main;
        assert.equal(inserted.id, ex.id);
        assert.equal(core.exceedsCeiling(inserted, limits[ex.id]), false, `${ex.id}: ${inserted.sets}x${inserted.reps_or_time}`);
    }
});

test('deleting a training or changing its rating takes the limit back, also in the plan', async () => {
    const start = async () => {
        H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')])]) });
        return (await save(logs([60, 60, 40], HARD))).body.sessionId;
    };
    let sessionId = await start();
    const removed = await H.call('delete-session', null, 'DELETE', { sessionId });
    assert.equal(removed.status, 200);
    assert.deepEqual([H.db.limitEvents.length, planned(PLANK), removed.body.limits], [0, '3x60 s', {}]);

    sessionId = await start();
    const change = (difficultyDeviation, rating) => H.call('update-exercise-log', { sessionId, exerciseId: PLANK, difficultyDeviation, rating, rir: 2 });
    const neutral = await change(null, 'ok');
    assert.deepEqual([neutral.body.limits, planned(PLANK)], [{}, '3x60 s']);
    await change('hard', 'hard');
    assert.equal(planned(PLANK), '3x45 s');
    assert.equal(H.db.limitEvents[0].created_at, H.db.sessions[0].completed_at, 'zmiana oceny zachowuje datę treningu');
});

test('limits can be set and cleared in the catalogue', async () => {
    H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')])]), overrides: [{ original_exercise_id: PLANK, replacement_exercise_id: EASIER, adjustment_type: 'devolution' }] });
    const change = (body) => H.call('exercise-limits', { exerciseId: PLANK, ...body });
    assert.equal((await change({ action: 'set_ceiling', unit: 'sec', set: 30, total: 60 })).status, 200);
    assert.equal(planned(PLANK), '2x30 s');
    assert.deepEqual((await change({ action: 'clear' })).body.limits, {});
    assert.equal(planned(PLANK), '3x60 s');
    for (const bad of [{ set: 30, total: 20 }, { set: 5, total: 20 }, { set: '30', total: 60 }, { unit: 'kg', set: 30, total: 60 }]) {
        assert.equal((await change({ action: 'set_ceiling', unit: 'sec', ...bad })).status, 400);
    }
    assert.equal((await change({ action: 'constructor' })).status, 400);
    assert.equal((await change({ action: 'restore_variant' })).status, 200);
    assert.equal(H.db.overrides.length, 0);
});

test('a blacklisted exercise leaves the current plan and an allowed one takes its place', async () => {
    H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '45 s'), entry('deadBugBasic', 3, '8')])]) });
    const { status, body } = await H.call('manage-blacklist', { exerciseId: PLANK, replacementId: null });
    assert.equal(status, 200);
    const main = body.plan.days[0].main;
    assert.equal(main.some((ex) => ex.id === PLANK), false);
    assert.equal(main.length, 2);
    assert.equal(main[0].category_id, H.byId[PLANK].category_id);

    const swapped = await H.call('manage-blacklist', { exerciseId: 'deadBugBasic', replacementId: main[0].id });
    assert.equal(swapped.body.plan, null, 'przy wymianie zamiennik wstawia telefon');
});

test('old “painful” marks no longer change anything', async () => {
    H.resetDb({ settings: makeSettings([makeDay(1, [entry(PLANK, 3, '60 s')])]) });
    const { body } = await save(logs([60, 60, 60], { painful: true }));
    assert.deepEqual([body.proposals, body.limitChanges, body.plan], [[], [], null]);
    const { isExplicitlyHard } = H.fn('_pain-monitoring.js');
    assert.equal(isExplicitlyHard({ status: 'completed', painful: true }), false);
});
