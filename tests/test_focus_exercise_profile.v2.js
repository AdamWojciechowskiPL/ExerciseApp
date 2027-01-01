'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { EXERCISES, resetDb, db, call } = require('./_clinical_harness.js');

const load = () => import(pathToFileURL(path.resolve(__dirname, '../training/exerciseProfile.js')).href);

test('every exercise in the base has a body area and a colour of its kind of work', async () => {
    const { getExerciseProfile, bodyFigureSvg, workKindClass, WORK_KINDS } = await load();
    const css = fs.readFileSync(path.resolve(__dirname, '../css/progress-bar.css'), 'utf8');
    for (const ex of EXERCISES) {
        const { zones, kind } = getExerciseProfile(ex);
        assert.notEqual(workKindClass(kind), 'kind-other', `${ex.id} (${ex.category_id})`);
        assert.equal(bodyFigureSvg(zones).match(/is-trained/g).length, zones.length, ex.id);
    }
    for (const { id } of WORK_KINDS) assert.match(css, new RegExp(`\\.kind-${id} \\{`));
});

test('stretches are not presented as strength work', async () => {
    const { getExerciseProfile } = await load();
    assert.equal(getExerciseProfile({ exerciseId: 'calfStretchOnStep', categoryId: 'calves' }).kind, 'Rozciąganie');
    assert.equal(getExerciseProfile({ exerciseId: 'calfRaise', categoryId: 'calves' }).kind, 'Siła');
});

test('an unknown category gets a neutral description', async () => {
    const { getExerciseProfile, workKindClass } = await load();
    assert.equal(getExerciseProfile({ categoryId: 'something_new' }).zones.length, 6);
    assert.equal(workKindClass(getExerciseProfile(undefined).kind), 'kind-other');
});

test('the server stores the choice of animation during preparation', async () => {
    resetDb({ settings: { ttsEnabled: true } });
    await call('save-settings', { prepAnimation: true }, 'PUT');
    assert.equal(db.settings.prepAnimation, true);
    assert.equal(db.settings.ttsEnabled, true);
});

test('the TV keeps the setup icons while only the time changes', () => {
    const elements = {};
    const element = (id) => elements[id] ||= { classList: { add() {}, remove() {}, toggle() {} }, style: {}, innerHTML: '', textContent: '' };
    let receive;
    const context = { addCustomMessageListener: (_, listener) => { receive = listener; }, setApplicationState() {}, addEventListener() {}, start() {} };
    const sandbox = {
        console: { log() {}, warn() {} }, navigator: {}, window: {},
        document: { getElementById: element, querySelector: element },
        cast: { framework: { CastReceiverContext: { getInstance: () => context }, system: { EventType: {}, MessageType: {} }, CastReceiverOptions: function () {} } }
    };
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../receiver/receiver.js'), 'utf8'), sandbox);
    const send = (type, payload) => receive({ data: { type, payload } });

    send('UPDATE_PROGRESS', { html: '<i></i>' });
    send('UPDATE_STATE', { exerciseName: 'Plank', timerValue: '0:01', nextSetup: [{ icon: 'icon-pos-prone' }] });
    send('UPDATE_STATE', { timerValue: '0:02' });
    assert.match(elements['next-setup'].innerHTML, /icon-pos-prone/);
    assert.equal(elements.timer.textContent, '0:02');
    assert.equal(elements['tv-progress-bar'].innerHTML, '<i></i>');

    send('UPDATE_STATE', { exerciseName: 'Koniec', timerValue: '0:00', nextSetup: [] });
    assert.equal(elements['next-setup'].innerHTML, '');
});
