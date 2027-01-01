'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { EXERCISES } = require('./_clinical_harness.js');

const ROOT = path.resolve(__dirname, '..');
const load = (file) => import(pathToFileURL(path.join(ROOT, file)).href);
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window ??= globalThis;

test('every position and equipment in the base has its own icon in the sprite', async () => {
    const { getExerciseSetup } = await load('training/exerciseSetup.js');
    const sprite = fs.readFileSync(path.join(ROOT, 'icons/sprite.svg'), 'utf8');
    for (const ex of EXERCISES) {
        const setup = getExerciseSetup(ex);
        assert.match(setup[0].icon, /^icon-pos-/, ex.id);
        for (const { icon, label } of setup) {
            assert.ok(sprite.includes(`<symbol id="${icon}"`), `${ex.id}: ${icon}`);
            assert.ok(label, icon);
        }
    }
});

test('equipment is shown only when the exercise needs it', async () => {
    const { getExerciseSetup } = await load('training/exerciseSetup.js');
    const labels = (exercise) => getExerciseSetup(exercise).map((item) => item.label);
    assert.deepEqual(labels({ id: 'a', position: 'standing', equipment: ['none'] }), ['Stojąco']);
    assert.deepEqual(labels({ id: 'a', position: 'half_kneeling', equipment: ['Step', 'Mini band'] }), ['Klęk na jednym kolanie', 'Mini band (krótka guma)', 'Stopień / podest']);
    assert.deepEqual(labels({ id: 'a', position: 'supine', equipment: ['Exercise mat', 'Mini band'] }), ['Na plecach', 'Mini band (krótka guma)']);
    assert.deepEqual(labels(undefined), []);
});

test('the library wins over data stored in an older plan', async () => {
    const { state } = await load('state.js');
    const { getExerciseSetup } = await load('training/exerciseSetup.js');
    state.exerciseLibrary = { a: { position: 'supine', equipment: ['Wall'] } };
    assert.deepEqual(getExerciseSetup({ exerciseId: 'a', position: 'standing', equipment: ['Chair'] }).map((item) => item.label), ['Na plecach', 'Ściana']);
});

test('the TV gets the icons of the next exercise', () => {
    const cast = fs.readFileSync(path.join(ROOT, 'training/castSync.js'), 'utf8');
    const receiver = fs.readFileSync(path.join(ROOT, 'receiver/receiver.js'), 'utf8');
    assert.match(cast, /nextSetup: getExerciseSetup\(nextWorkExercise\)/);
    assert.match(receiver, /if \(data\.nextSetup\) updateNextSetup\(data\.nextSetup\)/);
});
