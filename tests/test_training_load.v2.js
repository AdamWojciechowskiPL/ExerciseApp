'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = (file) => import(pathToFileURL(path.resolve(__dirname, '..', file)).href);
const DAY_MS = 24 * 60 * 60 * 1000;

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window ??= globalThis;

const LIBRARY = {
    easy: { categoryId: 'core_stability', difficultyLevel: 1 },
    hard: { categoryId: 'knee_stability', difficultyLevel: 3, metabolicIntensity: 2, kneeLoadLevel: 'high' },
    breath: { categoryId: 'breathing', difficultyLevel: 4 },
    mobility: { categoryId: 'hip_mobility', difficultyLevel: 2 },
    core2: { categoryId: 'core_stability', difficultyLevel: 2 }
};

async function setup() {
    const { state } = await load('state.js');
    Object.assign(state, { exerciseLibrary: LIBRARY, userPreferences: {}, exercisePace: {}, userProgress: {} });
    return { state, ...(await load('training/trainingLoad.js')) };
}

const plan = (id, extra = {}) => ({ main: [{ id, exerciseId: id, name: id, sets: '2', reps_or_time: '60 s', ...extra }] });
const session = (id, daysAgo, planId = 'rolling-1') => ({
    planId,
    completedAt: new Date(Date.now() - daysAgo * DAY_MS).toISOString(),
    sessionLog: [1, 2].map(() => ({ exerciseId: id, status: 'completed', reps_or_time: '60 s' }))
});

test('the same time gives a different load when exercise attributes differ', async () => {
    const { calculatePlanLoad } = await setup();
    assert.equal(calculatePlanLoad(plan('easy')), 4); // 2 min × 2
    assert.equal(calculatePlanLoad(plan('hard')), 17); // 2 min × (6 + 1 + 1.5)
});

test('breathing stays minimal and mobility counts less than resistance work', async () => {
    const { getExerciseEffort } = await setup();
    assert.equal(getExerciseEffort({ id: 'breath' }), 1);
    assert.ok(getExerciseEffort({ id: 'mobility' }) < getExerciseEffort({ id: 'core2' }));
});

test('own difficulty rating changes the effort', async () => {
    const { state, getExerciseEffort } = await setup();
    const base = getExerciseEffort({ id: 'core2' });
    state.userPreferences = { core2: { difficulty: 1 } };
    assert.equal(getExerciseEffort({ id: 'core2' }), base + 1);
    state.userPreferences = { core2: { difficulty: -1 } };
    assert.equal(getExerciseEffort({ id: 'core2' }), base - 1);
});

test('a planned session and the same session in history have equal load, also for one-sided work', async () => {
    const { calculatePlanLoad, calculateSessionLoad } = await setup();
    const { generateFlatExercises } = await load('training/flatPlanGenerator.js');
    const day = plan('hard', { sets: '4', reps_or_time: '10/str.', isUnilateral: true, tempo_or_iso: '2-1-2' });
    const sessionLog = generateFlatExercises(day).filter((step) => step.isWork)
        .map((step) => ({ exerciseId: step.exerciseId, status: 'completed', reps_or_time: step.reps_or_time, tempo_or_iso: step.tempo_or_iso }));
    assert.equal(sessionLog.length, 4);
    assert.equal(calculateSessionLoad({ sessionLog }), calculatePlanLoad(day));
});

test('comparison needs three plan sessions from the last 28 days', async () => {
    const { state, describePlanLoad } = await setup();
    state.userProgress = { a: [session('easy', 2), session('easy', 4)], b: [session('easy', 40), session('easy', 3, 'proto-1')] };
    assert.equal(describePlanLoad(plan('easy')).percent, null);
    state.userProgress.c = [session('easy', 6)];
    assert.deepEqual([describePlanLoad(plan('easy')).label, describePlanLoad(plan('easy')).percent], ['Typowe', 100]);
    assert.equal(describePlanLoad(plan('hard')).label, 'Większe');
    assert.equal(describePlanLoad(plan('breath')).label, 'Mniejsze');
});

test('a past session is compared only with earlier ones, a Bio-Protocol is not compared', async () => {
    const { state, describeSessionLoad } = await setup();
    const sessions = [session('easy', 8), session('easy', 6), session('easy', 4), session('hard', 2)];
    state.userProgress = { a: sessions };
    assert.equal(describeSessionLoad(sessions[2]).percent, null);
    assert.equal(describeSessionLoad(sessions[3]).label, 'Większe');
    assert.equal(describeSessionLoad(session('easy', 1, 'proto-1')).percent, null);
});
