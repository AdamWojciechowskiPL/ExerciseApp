'use strict';

// Limity dawki w telefonie: protokoły, ręczna wymiana i kopia planu. Moduły przeglądarki w Node.
const test = require('node:test');
const assert = require('node:assert/strict');
const { register } = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
require('./_clinical_harness.js');

const remoteImportStub = `export async function resolve(specifier, context, next) {
    return specifier.startsWith('https:') ? { url: 'data:text/javascript,export{}', shortCircuit: true } : next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(remoteImportStub)}`);
const storage = new Map();
globalThis.window = globalThis;
globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) };
globalThis.document ??= { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
const load = (file) => import(pathToFileURL(path.resolve(__dirname, '..', file)).href);

const ceiling = (unit, set, total) => ({ [unit]: { ceiling: { set, total }, floor: null } });
const step = (extra) => ({ exerciseId: 'a', name: 'A (Lewa)', isWork: true, categoryId: 'core_stability', isUnilateral: true, sets: '3', totalSets: 3, restBetweenSets: 15, ...extra });

test('a protocol never exceeds the ceiling, even with the slider at its maximum', async () => {
    const { state } = await load('state.js');
    const { scaleProtocol } = await load('protocolGenerator.js');
    const protocol = { totalDuration: 3 * 60 + 2 * 15, flatExercises: [step({ reps_or_time: '60 s', duration: 60, maxDuration: 90 })] };

    state.exerciseLimits = { a: ceiling('sec', 60, 140) };
    for (const factor of [0.5, 1, 1.5, 2]) {
        const [scaled] = scaleProtocol(protocol, factor).flatExercises;
        assert.ok(scaled.duration <= 60 && scaled.duration * Number(scaled.sets) <= 140, `${factor}: ${scaled.sets}x${scaled.reps_or_time}`);
        assert.equal(scaled.reps_or_time, `${scaled.duration} s`);
    }
    const capped = scaleProtocol(protocol, 1);
    assert.deepEqual([capped.flatExercises[0].sets, capped.flatExercises[0].reps_or_time, capped.flatExercises[0].limitedByCeiling], ['3', '45 s', true]);
    assert.equal(capped.totalDuration, 3 * 45 + 2 * 15);

    state.exerciseLimits = { a: ceiling('sec', 60, 60) };
    const single = scaleProtocol(protocol, 1);
    assert.deepEqual([single.flatExercises[0].sets, single.flatExercises[0].totalSets, single.totalDuration], ['1', 1, 60]);

    state.exerciseLimits = { a: ceiling('reps', 8, 16) };
    const [reps] = scaleProtocol({ totalDuration: 200, flatExercises: [step({ reps_or_time: '10', duration: 40, maxReps: 15 })] }, 1).flatExercises;
    assert.deepEqual([reps.sets, reps.reps_or_time, reps.duration], ['2', '8', 32]);

    state.exerciseLimits = {};
    assert.equal(scaleProtocol(protocol, 1).flatExercises[0].reps_or_time, '60 s');
});

test('a manual swap respects the maximum and the ceiling of the new exercise', async () => {
    const { state } = await load('state.js');
    const { buildSwappedDose, buildSwappedStepDose } = await load('doseLimits.js');
    const oldEx = { id: 'old', sets: '3', reps_or_time: '60 s' };
    const newEx = { id: 'a', categoryId: 'core_stability', maxDuration: 45 };
    state.exerciseLimits = {};
    assert.deepEqual(buildSwappedDose(oldEx, newEx), { sets: '3', reps_or_time: '45 s', limitedByCeiling: false });
    state.exerciseLimits = { a: ceiling('sec', 30, 60) };
    assert.deepEqual(buildSwappedDose(oldEx, newEx), { sets: '2', reps_or_time: '30 s', limitedByCeiling: true });

    const oneSided = { id: 'b', categoryId: 'glute_activation', isUnilateral: true, maxReps: 12 };
    assert.deepEqual(buildSwappedDose(oldEx, oneSided), { sets: '4', reps_or_time: '10/str.', limitedByCeiling: false });
    assert.equal(buildSwappedStepDose({ reps_or_time: '60 s' }, oneSided), '10', 'krok protokołu opisuje jedną stronę');
});

test('a plan corrected by the server replaces the copy in the phone', async () => {
    const { state } = await load('state.js');
    const { applyServerUpdate, listDoseLimits } = await load('doseLimits.js');
    const { savePlanToStorage } = await load('utils.js');
    savePlanToStorage({ id: 'old' });
    state.todaysDynamicPlan = { id: 'old' };
    applyServerUpdate({ limits: { a: ceiling('sec', 60, 140) }, plan: null });
    assert.equal(storage.size, 1, 'bez nowego planu kopia zostaje');
    assert.deepEqual(listDoseLimits('a'), [{ kind: 'ceiling', unit: 'sec', set: 60, total: 140 }]);
    applyServerUpdate({ plan: { id: 'new', days: [] } });
    assert.deepEqual([state.settings.dynamicPlanData.id, state.todaysDynamicPlan, storage.size], ['new', null, 0]);
    applyServerUpdate(null);
});

test('each set in the training knows that the ceiling shortened its dose', async () => {
    const { generateFlatExercises } = await load('training/flatPlanGenerator.js');
    const day = { main: [{ id: 'a', name: 'A', sets: '4', reps_or_time: '30 s/str.', isUnilateral: true, limitedByCeiling: true }] };
    const work = generateFlatExercises(day).filter((item) => item.isWork);
    assert.ok(work.length === 4 && work.every((item) => item.limitedByCeiling === true));
});

test('an answer names the training and the unit of its question', async () => {
    await load('state.js');
    const { default: dataStore } = await load('dataStore.js');
    const originalFetch = globalThis.fetch;
    let sent = null;
    globalThis.fetch = async (_url, options) => {
        sent = JSON.parse(options.body);
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    };
    try {
        await dataStore.answerProposal({ type: 'raise', exerciseId: 'a', sessionId: '7', unit: 'sec', name: 'A' }, true);
    } finally {
        globalThis.fetch = originalFetch;
    }
    assert.deepEqual(sent, { exerciseId: 'a', type: 'raise', sessionId: '7', unit: 'sec', accept: true });
});
