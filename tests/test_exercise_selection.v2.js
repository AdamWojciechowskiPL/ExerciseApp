'use strict';

// Układ sesji: filary, powrót znanych ćwiczeń, zamiana wariantów, wskazania. Zob. docs/dobor-cwiczen.md.
const test = require('node:test');
const assert = require('node:assert/strict');
const { requireApp } = require('./_test_helpers.v2');
const { EXERCISES, wizard, resetDb, db, call } = require('./_clinical_harness.js');

const structure = requireApp('generate-plan/session-structure.js');
const { PILLARS } = structure;
const DAY_MS = 24 * 60 * 60 * 1000;
const TODAY = structure.toDayNumber(new Date());
const RUNS = 12;

const makeEx = (id, extra = {}) => ({ id, category_id: 'core_stability', difficulty_level: 2, spine_load_level: 'low', knee_load_level: 'low', pain_relief_zones: [], ...extra });
const stateWith = (historyMap = {}, extra = {}) => ({ historyMap, preferencesMap: {}, promoted: new Map(), weeklyUsage: new Map(), lastPlannedDay: new Map(), dayNumber: TODAY, ...extra });
const daysAgo = (days) => new Date(Date.now() - days * DAY_MS);
const overrides = (...rows) => new Map(rows.map(([from, to, type, updatedAt]) => [from, { original_exercise_id: from, replacement_exercise_id: to, adjustment_type: type, updated_at: updatedAt }]));
const ids = (list) => list.map((ex) => ex.id);

async function sessionsFor(profile, runs = RUNS) {
    const sessions = [];
    for (let i = 0; i < runs; i++) {
        resetDb({});
        const { status, body } = await call('generate-plan', wizard(profile));
        assert.equal(status, 200);
        sessions.push(...body.plan.days.filter((day) => day.type === 'workout'));
    }
    return sessions;
}

const HEALTHY = { pain_locations: [], focus_locations: ['core'], pain_intensity: 0, daily_impact: 0, primary_goal: 'strength' };

test('every 30-minute session trains the trunk and the legs, and ends calmly', async () => {
    for (const profile of [{}, { pain_locations: ['knee'], focus_locations: ['knee'] }, HEALTHY]) {
        for (const day of await sessionsFor(profile)) {
            assert.ok(day.main.some(PILLARS.trunk), `no trunk work: ${ids(day.main)}`);
            assert.ok(day.main.some(PILLARS.lower), `no leg work: ${ids(day.main)}`);
            assert.ok(day.cooldown.every(PILLARS.settle), `cool-down is not calm: ${ids(day.cooldown)}`);
        }
    }
});

test('leg nerve sliders appear only with nerve symptoms in the back or leg', async () => {
    const nerve = (days) => days.flatMap((d) => [...d.warmup, ...d.main, ...d.cooldown]).filter((ex) => ex.category_id === 'nerve_flossing');
    assert.equal(nerve(await sessionsFor(HEALTHY)).length, 0);
    assert.equal(nerve(await sessionsFor({ pain_locations: ['neck'], focus_locations: ['neck'], pain_character: ['numbness'] })).length, 0);
    assert.ok(nerve(await sessionsFor({ pain_locations: ['low_back', 'sciatica'], pain_character: ['radiating'] })).length > 0);
});

test('sciatica without femoral symptoms gets sciatic sliders only', () => {
    const user = { pain_locations: ['sciatica'], pain_character: ['radiating'] };
    const sliders = EXERCISES.filter((ex) => ex.category_id === 'nerve_flossing');
    const allowed = sliders.filter((ex) => structure.indicationFactor(ex, user) > 0);
    assert.ok(allowed.length > 0 && allowed.length < sliders.length);
    assert.ok(allowed.every((ex) => ex.pain_relief_zones.includes('sciatica')));
});

test('an exercise returns after a rest day, but not when hard, disliked or done too often', () => {
    const ex = makeEx('a');
    const familiar = (log, extra) => structure.isFamiliar(ex, stateWith({ a: { status: 'completed', exposures: 2, ...log } }, extra));
    assert.equal(familiar({ date: daysAgo(3) }), true);
    assert.equal(familiar({ date: daysAgo(1) }), false);
    assert.equal(familiar({ date: daysAgo(25) }), false);
    assert.equal(familiar({ date: daysAgo(3), difficultyDeviation: 'hard' }), false);
    assert.equal(familiar({ date: daysAgo(3), exposures: structure.ROTATION_AFTER_EXPOSURES }), false);
    assert.equal(familiar({ date: daysAgo(3) }, { preferencesMap: { a: { score: -30 } } }), false);
});

test('an exercise stopped because of pain is paused for a week', () => {
    const factor = (days) => structure.structureFactor(makeEx('a'), 'main', {}, stateWith({ a: { status: 'stopped_pain', date: daysAgo(days), exposures: 1 } }));
    assert.equal(factor(3), 0);
    assert.ok(factor(8) > 0);
});

test('a demanding exercise is avoided on the following day', () => {
    const history = { a: { status: 'completed', date: daysAgo(1), exposures: 1 } };
    assert.ok(structure.structureFactor(makeEx('a', { difficulty_level: 3 }), 'main', {}, stateWith(history)) < 0.5);
    assert.equal(structure.structureFactor(makeEx('a', { difficulty_level: 1 }), 'main', {}, stateWith(history)), 1);
});

test('a replaced variant leaves the pool only when the new one is usable', () => {
    const pool = [makeEx('a'), makeEx('b'), makeEx('c')];
    const evolution = overrides(['a', 'b', 'evolution']);
    const swapped = structure.applyProgressions(pool, evolution);
    assert.deepEqual(ids(swapped.candidates), ['b', 'c']);
    assert.equal(swapped.promoted.get('b'), 'evolution');
    assert.deepEqual(ids(structure.applyProgressions(pool, evolution, (ex) => ex.id !== 'b').candidates), ['a', 'b', 'c']);
    assert.deepEqual(ids(structure.applyProgressions([makeEx('a')], evolution).candidates), ['a']);
});

test('progression chains, reversals and loops keep a sensible variant', () => {
    const pool = [makeEx('a'), makeEx('b'), makeEx('c')];
    const chain = structure.applyProgressions(pool, overrides(['a', 'b', 'evolution'], ['b', 'c', 'evolution']));
    assert.deepEqual(ids(chain.candidates), ['c']);
    const undated = structure.applyProgressions(pool, overrides(['a', 'b', 'evolution'], ['b', 'a', 'devolution']));
    assert.deepEqual(ids(undated.candidates), ['a', 'c']);
    const newerEvolution = structure.applyProgressions(pool, overrides(['a', 'b', 'evolution', '2026-12-20'], ['b', 'a', 'devolution', '2026-12-01']));
    assert.deepEqual(ids(newerEvolution.candidates), ['b', 'c']);
    const loop = structure.applyProgressions(pool, overrides(['a', 'b', 'evolution'], ['b', 'c', 'evolution'], ['c', 'a', 'evolution']));
    assert.deepEqual(ids(loop.candidates), ['a', 'b', 'c']);
});

test('at most one new exercise per session, none with severe pain', () => {
    const newSlots = (options, count = 5) => structure.planSlots('main', count, {}, options).filter((slot) => slot.preferNew).length;
    assert.equal(newSlots({ allowNovelty: true }), 1);
    assert.equal(newSlots({ allowNovelty: false }), 0);
});

test('short sessions keep the painful area and rotate the rest', () => {
    const user = { pain_locations: ['neck'] };
    const pillars = [0, 1].map((sessionIndex) => structure.planSlots('main', 2, user, { sessionIndex }).map((slot) => slot.pillar));
    assert.deepEqual(pillars, [['upper', 'trunk'], ['upper', 'lower']]);
});

test('main starts with the hardest exercise, ends with a liked one, conditioning stays last', () => {
    const easy = makeEx('easy', { difficulty_level: 1 });
    const hard = makeEx('hard', { difficulty_level: 4 });
    const liked = makeEx('liked', { difficulty_level: 3 });
    const cardio = makeEx('cardio', { category_id: 'conditioning_low_impact', difficulty_level: 5 });
    assert.deepEqual(ids(structure.orderMain([easy, liked, hard], { liked: { score: 15 } })), ['hard', 'easy', 'liked']);
    assert.deepEqual(ids(structure.orderMain([easy, liked, hard], { hard: { score: 90 } })), ['hard', 'liked', 'easy']);
    assert.deepEqual(ids(structure.orderMain([cardio, easy, hard])), ['hard', 'easy', 'cardio']);
});

test('the next plan brings back exercises from last week and labels them', async () => {
    let familiar = 0;
    let labelled = 0;
    for (let run = 0; run < RUNS; run++) {
        resetDb({});
        const first = (await call('generate-plan', wizard({}))).body.plan;
        const done = new Set();
        first.days.forEach((day, i) => {
            if (day.type !== 'workout') return;
            day.main.forEach((ex) => done.add(ex.id));
            db.sessions.push({
                session_id: i + 1,
                completed_at: daysAgo(8 - i).toISOString(),
                session_data: { sessionLog: day.main.map((ex) => ({ exerciseId: ex.id, status: 'completed', currentSet: 1 })) }
            });
        });
        const second = (await call('generate-plan', wizard({}))).body.plan;
        const main = second.days.flatMap((day) => day.main);
        familiar += main.filter((ex) => done.has(ex.id)).length / main.length;
        labelled += main.filter((ex) => ['familiar', 'new', 'progression', 'easier_variant'].includes(ex.selectionReason)).length / main.length;
    }
    assert.ok(familiar / RUNS > 0.35, `only ${Math.round(familiar / RUNS * 100)}% returned`);
    assert.equal(labelled / RUNS, 1);
});
