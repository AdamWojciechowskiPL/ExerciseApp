'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { EXERCISES, resetDb, db, call } = require('./_clinical_harness.js');

const load = () => import(pathToFileURL(path.resolve(__dirname, '../training/exerciseProfile.js')).href);

test('every exercise in the base has a named body area and kind of work', async () => {
    const { getExerciseProfile, bodyFigureSvg } = await load();
    for (const ex of EXERCISES) {
        const { label, zones, kind } = getExerciseProfile(ex);
        assert.ok(label && kind, `${ex.id} (${ex.category_id})`);
        assert.equal(bodyFigureSvg(zones).match(/is-trained/g).length, zones.length, ex.id);
    }
});

test('stretches are not presented as strength work', async () => {
    const { getExerciseProfile } = await load();
    assert.equal(getExerciseProfile({ exerciseId: 'calfStretchOnStep', categoryId: 'calves' }).kind, 'Rozciąganie');
    assert.equal(getExerciseProfile({ exerciseId: 'calfRaise', categoryId: 'calves' }).kind, 'Siła');
});

test('an unknown category gets a neutral description', async () => {
    const { getExerciseProfile } = await load();
    assert.deepEqual(getExerciseProfile({ categoryId: 'something_new' }).label, 'Całe ciało');
    assert.equal(getExerciseProfile(undefined).kind, '');
});

test('the server stores the choice of animation during preparation', async () => {
    resetDb({ settings: { ttsEnabled: true } });
    await call('save-settings', { prepAnimation: true }, 'PUT');
    assert.equal(db.settings.prepAnimation, true);
    assert.equal(db.settings.ttsEnabled, true);
});
