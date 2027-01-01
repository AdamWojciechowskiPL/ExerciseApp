'use strict';

// Czas serii w dzienniku treningu. Prawdziwy przebieg: przerwa, ćwiczenie, „GOTOWE”. Moduły przeglądarki w Node.
const test = require('node:test');
const assert = require('node:assert/strict');
const { register } = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const core = require('../shared/dose-limits-core.js');

const remoteImportStub = `export async function resolve(specifier, context, next) {
    return specifier.startsWith('https:') ? { url: 'data:text/javascript,export{}', shortCircuit: true } : next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(remoteImportStub)}`);

const makeElement = () => ({
    style: {}, dataset: {}, textContent: '', innerHTML: '',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {}, removeEventListener() {}, appendChild() {}, setAttribute() {}, removeAttribute() {},
    querySelector: () => null, querySelectorAll: () => [], closest: () => null
});
const storage = new Map();
globalThis.window = globalThis;
globalThis.requestAnimationFrame = () => 0;
globalThis.navigator ??= {}; // brak w Node 20
globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) };
globalThis.document = { getElementById: makeElement, querySelector: () => null, querySelectorAll: () => [], createElement: makeElement, addEventListener() {}, body: makeElement() };
const load = (file) => import(pathToFileURL(path.resolve(__dirname, '..', file)).href);

// Własny zegar: w Node 20 atrapa z node:test nie zatrzymuje interwału skasowanego w jego własnym wywołaniu.
const intervals = new Map();
let lastInterval = 0;
const fakeClock = {
    setInterval: (callback) => { intervals.set(++lastInterval, callback); return lastInterval; },
    clearInterval: (id) => intervals.delete(id)
};
function passSeconds(seconds) {
    for (let i = 0; i < seconds; i++) {
        for (const [id, callback] of [...intervals]) if (intervals.has(id)) callback();
    }
}

const REST_SECONDS = 45;
const rest = (id) => ({ uniqueId: id, name: 'Przerwa', isRest: true, isWork: false, duration: REST_SECONDS });
const plank = (currentSet) => ({
    uniqueId: `plank-${currentSet}`, id: 'plankForearm', name: 'Forearm Plank', isWork: true, categoryId: 'core_stability',
    currentSet, totalSets: 2, reps_or_time: '45 s', limitedByCeiling: true
});

test('the time of a set comes from its own stopwatch, never from the rest before it', async (t) => {
    const original = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval };
    Object.assign(globalThis, fakeClock);
    t.after(() => Object.assign(globalThis, original));

    const { state } = await load('state.js');
    const { focus } = await load('dom.js');
    const { startExercise, moveToNextExercise } = await load('training.js');
    for (const key of ['exerciseName', 'exerciseDetails', 'focusDescription', 'nextExerciseName', 'nextExerciseSetup', 'timerDisplay', 'repBasedDoneBtn', 'pauseResumeBtn']) focus[key] = makeElement();
    state.completionSound = () => {};
    state.tts.isSupported = false;
    state.tts.isSoundOn = false;

    /** Dwie serie planka, każda po pełnej przerwie i zakończona po podanym czasie. */
    const train = async (secondsPerSet) => {
        state.sessionLog = [];
        // Ostatni krok tylko po to, żeby trening się nie skończył i nie otworzył podsumowania.
        state.flatExercises = [rest('r1'), plank(1), rest('r2'), plank(2), rest('r3'), { ...plank(1), uniqueId: 'next' }];
        await startExercise(0);
        for (const seconds of secondsPerSet) {
            passSeconds(REST_SECONDS);
            assert.equal(state.flatExercises[state.currentExerciseIndex].isWork, true, 'przerwa skończyła się sama');
            passSeconds(seconds);
            moveToNextExercise();
        }
        return state.sessionLog;
    };
    const isSuccess = (log) => core.isSuccessfulUnder(core.describePerformance(log), { set: 45, total: 90 });

    const immediate = await train([0, 0]);
    assert.deepEqual(immediate.map((entry) => entry.duration), [0, 0]);
    assert.equal(isSuccess(immediate), false);

    const real = await train([45, 44]);
    assert.deepEqual(real.map((entry) => entry.duration), [45, 44]);
    assert.equal(isSuccess(real), true);
});
