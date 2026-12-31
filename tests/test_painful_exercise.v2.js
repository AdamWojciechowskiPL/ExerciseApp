'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { register } = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const H = require('./_clinical_harness.js');
const structure = H.app('netlify/functions/generate-plan/session-structure.js');
const { applyMicroLoading } = H.app('netlify/functions/_amps-engine.js');
const { isExplicitlyEasy } = H.app('netlify/functions/_pain-monitoring.js');

const remoteImportStub = `export async function resolve(specifier, context, next) {
    return specifier.startsWith('https:') ? { url: 'data:text/javascript,export{}', shortCircuit: true } : next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(remoteImportStub)}`);
globalThis.window = globalThis;
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document ??= { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
const load = (file) => import(pathToFileURL(path.resolve(__dirname, '..', file)).href);

const daysAgo = (n) => new Date(Date.now() - n * 86400000);
const log = (id, extra = {}) => ({ exerciseId: id, name: id, status: 'completed', currentSet: 1, reps_or_time: '10', duration: 60, ...extra });
const session = (id, days, sessionLog, pain = 2) => ({
    session_id: id, completed_at: daysAgo(days).toISOString(),
    session_data: { sessionLog, feedback: { type: 'pain_monitoring', schema_version: 1, during: { max_nprs: pain } } }
});
const plannedIds = (plan) => plan.days.flatMap((day) => [...day.warmup, ...day.main, ...day.cooldown].map((ex) => ex.id));

test('a painful exercise is paused for a week and counts as too hard', () => {
    const state = (days) => ({ historyMap: { a: { painful: true, date: daysAgo(days), exposures: 1 } }, dayNumber: structure.toDayNumber(new Date()) });
    const ex = { id: 'a', difficulty_level: 1, category_id: 'core_stability' };
    assert.equal(structure.structureFactor(ex, 'main', {}, state(6)), 0);
    assert.ok(structure.structureFactor(ex, 'main', {}, state(7)) > 0);
    assert.equal(structure.isFamiliar(ex, state(8)), false);
    assert.equal(applyMicroLoading(3, { status: 'completed', painful: true }), 2);
    assert.equal(isExplicitlyEasy({ status: 'completed', difficultyDeviation: 'easy', painful: true }), false);
});

test('the generated plan leaves out painful exercises, also skipped ones', async () => {
    H.resetDb();
    const first = await H.call('generate-plan', H.wizard());
    const [done, skipped] = [...new Set(plannedIds(first.body.plan))];
    let offeredWithoutFlag = 0;
    for (let i = 0; i < 5; i++) {
        for (const painful of [true, false]) {
            H.resetDb({ sessions: [session(1, 1, [log(done, { painful }), log(skipped, { status: 'skipped', painful })])] });
            const { status, body } = await H.call('generate-plan', H.wizard());
            assert.equal(status, 200);
            // Siódmego dnia od treningu ćwiczenie może już wrócić, a plan obejmuje dni 1–7.
            const early = { days: body.plan.days.slice(0, 6) };
            const offered = plannedIds(early).filter((id) => id === done || id === skipped).length;
            if (painful) assert.equal(offered, 0);
            else offeredWithoutFlag += offered;
        }
    }
    assert.ok(offeredWithoutFlag > 0, 'bez znacznika ćwiczenia wracają, inaczej test nic nie sprawdza');
});

test('saving a session: the painful exercise is adapted before a merely hard one', async () => {
    const [hard, painful] = H.EXERCISES.map((ex) => ex.id);
    H.resetDb({ settings: { wizardData: H.wizard() } });
    const res = await H.call('save-session', {
        planId: 'p', startedAt: daysAgo(0.1).toISOString(), completedAt: daysAgo(0).toISOString(),
        sessionLog: [log(hard, { rating: 'hard', difficultyDeviation: 'hard' }), log(painful, { painful: true })]
    });
    assert.equal(res.status, 201);
    assert.deepEqual([res.body.adaptation.original, res.body.adaptation.type, res.body.adaptation.painful], [painful, 'micro_dose', true]);
    assert.equal(H.db.sessions[0].session_data.sessionLog[1].painful, true);
});

test('the mark can be changed in history without touching the difficulty rating', async () => {
    const rated = { rating: 'ok', rir: 2, inferred: true };
    H.resetDb({ sessions: [session(1, 1, [log('a', rated), log('a', { ...rated, status: 'skipped' }), log('b', rated)])] });
    const mark = (painful) => H.call('update-exercise-log', { sessionId: 1, exerciseId: 'a', painful });
    assert.equal((await mark(true)).status, 200);
    const saved = () => H.db.sessions[0].session_data.sessionLog;
    assert.deepEqual(saved().map((entry) => entry.painful), [true, undefined, undefined]);
    assert.deepEqual([saved()[0].rating, saved()[0].rir, saved()[0].inferred], ['ok', 2, true]);
    await mark(false);
    assert.equal(saved()[0].painful, false);

    await H.call('update-exercise-log', { sessionId: 1, exerciseId: 'b', difficultyDeviation: 'hard' });
    assert.deepEqual([saved()[2].rating, saved()[2].inferred, saved()[2].painful], ['hard', false, undefined]);
});

test('protocols and manual swaps do not offer exercises marked in the last week', async () => {
    const { state } = await load('state.js');
    const { getPainPausedIds, getUserClinicalContext } = await load('clinicalContext.js');
    const past = (days, sessionLog) => ({ completedAt: daysAgo(days).toISOString(), sessionLog });
    state.userProgress = {
        x: [past(2, [log('recent', { painful: true }), log('skipped', { status: 'skipped', painful: true }), log('fine')])],
        y: [past(8, [log('old', { painful: true })])],
        z: [past(4, [log('better', { painful: true })]), past(1, [log('better')])]
    };
    assert.deepEqual([...getPainPausedIds()].sort(), ['recent', 'skipped']);
    state.blacklist = ['disliked'];
    assert.deepEqual([...getUserClinicalContext().blockedIds].sort(), ['disliked', 'recent', 'skipped']);
});
