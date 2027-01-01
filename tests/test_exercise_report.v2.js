'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window ??= globalThis;
const load = () => import(pathToFileURL(path.resolve(__dirname, '../ui/exerciseReport.js')).href);
const sets = (name, reps, durations, extra = {}) => durations.map((duration) => ({ name, reps_or_time: reps, duration, totalSets: durations.length, ...extra }));
const sided = (reps, pairs, totalSets) => pairs.flatMap(([left, right]) => [
    { name: 'Open book (Lewa)', reps_or_time: reps, duration: left, totalSets },
    { name: 'Open book (Prawa)', reps_or_time: reps, duration: right, totalSets }
]);
const words = async (input) => {
    const { describeSets } = await load();
    const { plan, resultLabel, results } = describeSets(input);
    return [plan, resultLabel, results.map(({ text, isShort }) => text + (isShort ? '!' : '')).join(', ')].map((text) => text.replaceAll('\u00a0', ' '));
};

test('a timed exercise shows the plan and marks sets that fell short', async () => {
    assert.deepEqual(await words(sets('Plank', '60 s', [60, 59, 40])), ['3 serie po 60 s', 'Wykonane', '60 s, 59 s, 40 s!']);
    assert.deepEqual(await words(sets('Rower', '10 min', [605])), ['1 seria po 10 min', 'Wykonane', '10:05']);
});

test('one set per side is one set, not two', async () => {
    assert.deepEqual(await words(sided('10', [[73, 64]], 1)), ['1 seria po 10 powtórzeń na stronę', 'Czas', 'lewa 1:13, prawa 1:04']);
    assert.deepEqual(await words(sided('3', [[20, 21], [22, 23]], 2)), ['2 serie po 3 powtórzenia na stronę', 'Czas', 'lewa 0:20, prawa 0:21, lewa 0:22, prawa 0:23']);
});

test('the plan counts skipped sets, and a missing measurement is not a result', async () => {
    assert.deepEqual(await words(sets('Plank', '45 s', [45, 45], { totalSets: 5 })), ['5 serii po 45 s', 'Wykonane', '45 s, 45 s']);
    assert.deepEqual(await words(sets('Przysiad', '12', [0, 0, 0])), ['3 serie po 12 powtórzeń', 'Czas', '']);
    assert.deepEqual(await words(sets('Przysiad', 'MAX', [30])), ['1 seria po MAX', 'Czas', '0:30']);
});

test('a set without a rating is not shown as too hard', async () => {
    const { difficultyOf } = await load();
    assert.equal(difficultyOf({ rir: null, rating: null, difficultyDeviation: null }), 'ok');
    assert.equal(difficultyOf({ rir: 0 }), 'hard');
    assert.equal(difficultyOf({ difficultyDeviation: 'hard' }), 'hard');
    assert.equal(difficultyOf({ rir: 4 }), 'easy');
});

test('only "never" is marked as removing the exercise', async () => {
    const { renderRatingHTML } = await load();
    const html = renderRatingHTML({ difficulty: 'ok', frequency: 'never', neverMessage: 'Zniknie z planu.' });
    assert.equal(html.match(/<button/g).length, 6);
    assert.match(html, /is-never" data-kind="frequency" data-value="never" aria-pressed="true"/);
    assert.doesNotMatch(html, /never-message" role="status" hidden/);
    assert.equal(renderRatingHTML({ neverMessage: '' }).match(/<button/g).length, 3);
});
