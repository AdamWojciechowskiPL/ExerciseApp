'use strict';

// Moduły przeglądarki uruchamiane w Node z minimalną atrapą okna, na pełnej bazie ćwiczeń.
const test = require('node:test');
const assert = require('node:assert/strict');
const { register } = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { byId, resetDb, call, wizard, NO_EXERTIONAL_SYMPTOMS } = require('./_clinical_harness.js');

// auth.js pobiera bibliotekę z sieci; test zastępuje ją pustym modułem.
const remoteImportStub = `export async function resolve(specifier, context, next) {
    return specifier.startsWith('https:') ? { url: 'data:text/javascript,export{}', shortCircuit: true } : next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(remoteImportStub)}`);

const storage = new Map();
const emptyElement = () => ({ classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: {}, addEventListener() {}, appendChild() {} });
globalThis.window = globalThis;
globalThis.addEventListener ??= () => {};
globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: emptyElement, addEventListener() {}, body: emptyElement() };
globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key)
};

const load = (file) => import(pathToFileURL(path.resolve(__dirname, '..', file)).href);

async function signIn(overrides = {}, meta = {}) {
    const { state } = await load('state.js');
    const data = wizard(overrides);
    resetDb({ settings: { wizardData: data } });
    const { body } = await call('get-app-content', {}, 'GET');
    state.exerciseLibrary = body.exercises;
    state.settings.wizardData = data;
    state.settings.dynamicPlanData = { meta };
    state.settings.safety_block = null;
    storage.clear();
    return state;
}

const overLimit = (step) => {
    const source = byId[step.exerciseId];
    const value = parseInt(step.reps_or_time, 10);
    return /s|min/.test(step.reps_or_time)
        ? source.max_recommended_duration > 0 && value > source.max_recommended_duration
        : source.max_recommended_reps > 0 && value > source.max_recommended_reps;
};

const PROTOCOLS = [['burn', 'metabolic'], ['booster', 'core'], ['flow', 'full_body'], ['flow', 'office'], ['calm', 'sleep'], ['reset', 'full_body']];

test('protocols use only allowed exercises and never exceed the limits, also with the time slider', async () => {
    const { generateBioProtocol, scaleProtocol } = await load('protocolGenerator.js');
    const { checkExerciseAvailability } = await load('clinicalEngine.js');
    const { getUserClinicalContext } = await load('clinicalContext.js');
    const profiles = [
        {},
        { trigger_movements: ['bending_forward', 'twisting'], pain_intensity: 6 },
        { exercise_medical_clearance: { ...NO_EXERTIONAL_SYMPTOMS, cvd: true } },
        { pain_intensity: 9, daily_impact: 8, equipment_available: ['none'] }
    ];
    let checked = 0;
    for (const overrides of profiles) {
        const state = await signIn(overrides);
        for (const [mode, focusZone] of PROTOCOLS) {
            for (let i = 0; i < 10; i++) {
                let protocol;
                try {
                    protocol = generateBioProtocol({ mode, focusZone, durationMin: 10, userContext: state.settings.wizardData });
                } catch (error) {
                    assert.match(error.message, /Wybierz inną sesję/);
                    continue;
                }
                for (const variant of [protocol, scaleProtocol(protocol, 0.5), scaleProtocol(protocol, 2)]) {
                    for (const step of variant.flatExercises.filter((item) => item.isWork)) {
                        const ex = { id: step.exerciseId, ...state.exerciseLibrary[step.exerciseId] };
                        assert.ok(checkExerciseAvailability(ex, getUserClinicalContext()).allowed, `${mode}: ${step.exerciseId}`);
                        assert.ok(!overLimit(step), `${mode}: ${step.exerciseId} ${step.reps_or_time}`);
                        checked++;
                    }
                }
            }
        }
    }
    assert.ok(checked > 500);
});

test('the SOS mode no longer exists', async () => {
    const { generateBioProtocol } = await load('protocolGenerator.js');
    await signIn();
    const protocol = generateBioProtocol({ mode: 'reset', focusZone: 'full_body', durationMin: 5, userContext: {} });
    assert.notEqual(protocol.mode, 'sos');
});

test('manual swap offers only safe exercises from the same category', async () => {
    const { workoutMixer } = await load('workoutMixer.js');
    const { checkExerciseAvailability } = await load('clinicalEngine.js');
    const { getUserClinicalContext } = await load('clinicalContext.js');
    const state = await signIn({ trigger_movements: ['bending_backward'], physical_restrictions: ['no_kneeling'] });
    const library = Object.entries(state.exerciseLibrary);
    const isAllowed = (id) => checkExerciseAvailability({ id, ...state.exerciseLibrary[id] }, getUserClinicalContext()).allowed;
    assert.ok(library.some(([id]) => !isAllowed(id)), 'ograniczenia muszą coś wykluczać, inaczej test nic nie sprawdza');

    let offered = 0;
    for (const [id, data] of library) {
        for (const alternative of workoutMixer.listAlternatives(data.categoryId, id)) {
            assert.ok(isAllowed(alternative.id), `${id} -> ${alternative.id}`);
            assert.equal(alternative.categoryId, data.categoryId);
            assert.notEqual(alternative.id, id);
            offered++;
        }
    }
    assert.ok(offered > 0);
});

test('pain feedback carries only the pain reported after training', async () => {
    const { buildPainFeedback } = await load('ui/painCheck.js');
    assert.deepEqual(buildPainFeedback(4), { type: 'pain_monitoring', schema_version: 1, during: { max_nprs: 4 } });
});

test('safety block works offline and reaches the account later', async () => {
    const gate = await load('safetyGate.js');
    const state = await signIn();
    const originalFetch = globalThis.fetch;
    const originalError = console.error;
    console.error = () => {};
    try {
        globalThis.fetch = async () => { throw new Error('offline'); };
        await gate.raiseSafetyBlock(['cauda_equina_symptoms']);
        assert.equal(gate.getActiveSafetyBlock().level, 'immediate');

        state.settings.safety_block = null; // ponowne uruchomienie, serwer jeszcze nie zna blokady
        assert.equal(gate.getActiveSafetyBlock().level, 'immediate');

        const sent = [];
        globalThis.fetch = async (url, options) => {
            sent.push(JSON.parse(options.body));
            return { ok: true, status: 200, text: async () => JSON.stringify({ safety_block: sent.at(-1).raise_safety_block }) };
        };
        await gate.syncSafetyBlock();
        assert.equal(sent[0].raise_safety_block.flags[0], 'cauda_equina_symptoms');

        state.settings.safety_block = null; // zdjęta na innym urządzeniu
        await gate.syncSafetyBlock();
        assert.equal(gate.getActiveSafetyBlock(), null);
    } finally {
        globalThis.fetch = originalFetch;
        console.error = originalError;
    }
});

test('emergency block shows the 112 call and every reason', async () => {
    const { generateSafetyBlockHTML } = await load('safetyGate.js');
    const { CODES } = globalThis.__ClinicalTriage;
    for (const [code, { level, label }] of Object.entries(CODES)) {
        const html = generateSafetyBlockHTML({ level, flags: [code] });
        assert.ok(html.includes(label));
        assert.equal(html.includes('tel:112'), level !== 'planned', code);
    }
});

test('a symptom reported while the plan is being generated stays on the device', async () => {
    const { settingsStore } = await load('settingsStore.js');
    const gate = await load('safetyGate.js');
    const state = await signIn();
    const originalFetch = globalThis.fetch;
    try {
        globalThis.fetch = async (url) => {
            if (String(url).includes('generate-plan')) state.settings.safety_block = { level: 'immediate', flags: ['progressive_neuro_deficit'], created_at: '2026-12-01T10:00:00.000Z' };
            return { ok: true, status: 200, text: async () => JSON.stringify({ plan: { days: [] } }) };
        };
        await settingsStore.generateDynamicPlan({});
        assert.equal(gate.getActiveSafetyBlock()?.level, 'immediate');

        state.settings.safety_block = null;
        globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ plan: { days: [] } }) });
        await settingsStore.generateDynamicPlan({});
        assert.equal(gate.getActiveSafetyBlock(), null);
    } finally { globalThis.fetch = originalFetch; }
});

test('protocol: every set is a separate step with a rest, on each side of the body (audit R9)', async () => {
    const { generateBioProtocol, expandProtocolSets } = await load('protocolGenerator.js');
    const state = await signIn();
    let multiSet = 0;
    for (let i = 0; i < 60; i++) {
        const [mode, focusZone] = PROTOCOLS[i % PROTOCOLS.length];
        const protocol = generateBioProtocol({ mode, focusZone, durationMin: 15, userContext: state.settings.wizardData });
        const steps = expandProtocolSets(protocol.flatExercises);
        for (const card of protocol.flatExercises.filter((step) => step.isWork)) {
            const sets = steps.filter((step) => step.isWork && step.uniqueId.startsWith(card.uniqueId));
            assert.equal(sets.length, Number(card.sets), card.name);
            assert.deepEqual(sets.map((step) => step.currentSet), sets.map((_, index) => index + 1));
            if (sets.length > 1) multiSet++;
        }
        assert.equal(steps.reduce((sum, step) => sum + step.duration, 0), protocol.totalDuration, 'shown time equals real time');
        assert.ok(steps.every((step, index) => index === 0 || !step.isWork || !steps[index - 1].isWork || step.exerciseId !== steps[index - 1].exerciseId));
        const ids = steps.filter((step) => step.isWork).map((step) => step.uniqueId);
        assert.equal(new Set(ids).size, ids.length);
    }
    assert.ok(multiSet > 0);
});

test('session backup belongs to one account and is checked against the current answers (audit R8)', async () => {
    const recovery = await load('sessionRecovery.js');
    const state = await signIn();
    const woodChop = { exerciseId: 'woodChop', isWork: true };
    const bridge = { exerciseId: Object.keys(state.exerciseLibrary).find((id) => state.exerciseLibrary[id].isAllowed && byId[id].spine_motion_profile === 'neutral'), isWork: true };
    storage.set('training_session_backup', JSON.stringify({ version: 1, savedAt: new Date().toISOString() }));
    assert.equal(recovery.getSessionBackup(), null, 'a copy without an owner is dropped');

    recovery.saveSessionBackup({ flatExercises: [woodChop, bridge], currentExerciseIndex: 1, sessionLog: [] });
    assert.ok([...storage.keys()].includes('training_session_backup_local'));
    const backup = recovery.getSessionBackup();
    assert.equal(recovery.getResumeProblem(backup), null);
    assert.match(recovery.getResumeProblem(backup, new Date(Date.now() + 2 * 86400000)), /innego dnia/);

    state.settings.wizardData = wizard({ trigger_movements: ['twisting'] });
    assert.equal(recovery.getResumeProblem(backup), null, 'finished steps do not matter');
    assert.match(recovery.getResumeProblem({ ...backup, currentExerciseIndex: 0 }), /nie pasuje/);
});

test('training waits until the plan includes the reported pain (audit R12)', async () => {
    const { refreshPlan, redirectIfTrainingOnHold } = await load('ui/painCheck.js');
    const { PENDING_PLAN_REFRESH_KEY } = await load('clinicalContext.js');
    const { default: dataStore } = await load('dataStore.js');
    await signIn();
    const original = { generate: dataStore.generateDynamicPlan, alert: globalThis.alert, error: console.error };
    const alerts = [];
    globalThis.alert = (message) => alerts.push(message);
    console.error = () => {};
    try {
        assert.equal(await redirectIfTrainingOnHold(), false);
        dataStore.generateDynamicPlan = async () => {
            assert.ok(storage.get(PENDING_PLAN_REFRESH_KEY), 'marked before the attempt');
            throw new Error('offline');
        };
        await refreshPlan();
        assert.ok(storage.get(PENDING_PLAN_REFRESH_KEY));
        assert.match(alerts[0], /wstrzymane/);
    } finally {
        dataStore.generateDynamicPlan = original.generate;
        globalThis.alert = original.alert;
        console.error = original.error;
        storage.clear();
    }
});

test('cofnięcie „Nie lubię” usuwa blokadę i pobiera bibliotekę na nowo', async (t) => {
    const { default: dataStore } = await load('dataStore.js');
    const state = await signIn();
    state.blacklist = ['a', 'b'];
    const calls = [];
    let status = 500;
    const originalFetch = global.fetch;
    global.fetch = async (url, options = {}) => {
        calls.push([url.split('/').pop(), options.method]);
        const body = url.endsWith('get-app-content') ? { exercises: { a: { name: 'A', isAllowed: true } } } : {};
        return { ok: status === 200, status, text: async () => JSON.stringify(body) };
    };
    t.after(() => { global.fetch = originalFetch; });
    t.mock.method(console, 'log', () => {});

    await assert.rejects(dataStore.removeFromBlacklist('a'));
    assert.deepEqual(state.blacklist, ['a', 'b'], 'nieudane żądanie nie zmienia listy');

    status = 200;
    calls.length = 0;
    await dataStore.removeFromBlacklist('a');
    assert.deepEqual(calls, [['manage-blacklist', 'DELETE'], ['get-app-content', 'GET']]);
    assert.deepEqual(state.blacklist, ['b']);
    assert.equal(state.exerciseLibrary.a.isAllowed, true);
});
