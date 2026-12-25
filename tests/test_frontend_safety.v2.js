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
    const { assistant } = await load('assistantEngine.js');
    const plan = { warmup: [], main: [{ sets: '3', reps_or_time: '10' }], cooldown: [] };
    for (let level = 0; level <= 10; level++) {
        const { main, _modificationInfo } = assistant.adjustTrainingVolume(plan, level);
        assert.ok(Number(main[0].sets) <= 3, `level ${level} must not add sets`);
        assert.ok(['standard', 'eco', 'care'].includes(_modificationInfo.appliedMode));
    }
});

test('manual swap offers a safe exercise or keeps the original', async () => {
    const { workoutMixer } = await load('workoutMixer.js');
    const { checkExerciseAvailability } = await load('clinicalEngine.js');
    const { getUserClinicalContext } = await load('clinicalContext.js');
    const state = await signIn({ trigger_movements: ['bending_backward'], physical_restrictions: ['no_kneeling'] });
    for (const [id, data] of Object.entries(state.exerciseLibrary)) {
        const original = { id, exerciseId: id, reps_or_time: '10', sets: '3', ...data };
        const variant = workoutMixer.getAlternative(original, id);
        if (variant === original) continue;
        const ex = { id: variant.id, ...state.exerciseLibrary[variant.id] };
        assert.ok(checkExerciseAvailability(ex, getUserClinicalContext()).allowed, `${id} -> ${variant.id}`);
    }
});

test('stopping for pain removes the remaining sets of this exercise and leaves no stray breaks', async () => {
    const { removeRemainingSets } = await load('training.js');
    const work = (id, uniqueId) => ({ isWork: true, exerciseId: id, uniqueId });
    const rest = { isWork: false, isRest: true };
    const steps = [rest, work('a', 1), rest, work('a', 2), rest, work('b', 3), rest, work('a', 4), rest, work('c', 5)];
    const result = removeRemainingSets(steps, 1);
    assert.deepEqual(result.map((step) => step.uniqueId || 'rest'), ['rest', 1, 'rest', 3, 'rest', 5]);
    assert.deepEqual(removeRemainingSets([work('a', 1), rest, work('a', 2)], 0).length, 1);
});

test('next-day question: only the last session, from the next day, for three days', async () => {
    const { getSessionAwaitingNextDayAnswer, buildPainFeedback } = await load('ui/painCheck.js');
    const { mergeSessionParams } = await load('state.js');
    const state = await signIn();
    const now = new Date('2026-12-10T08:00:00');
    const session = (hoursAgo, feedback) => ({ sessionId: hoursAgo, completedAt: new Date(now - hoursAgo * 3600 * 1000).toISOString(), feedback });
    const ask = (...sessions) => { state.userProgress = { day: sessions }; return getSessionAwaitingNextDayAnswer(now)?.sessionId ?? null; };

    mergeSessionParams({ baselinePain: 3 });
    const answered = buildPainFeedback(4);
    assert.deepEqual(answered, { type: 'pain_monitoring', schema_version: 1, baseline_nprs: 3, during: { max_nprs: 4 } });

    assert.equal(ask(session(2, answered)), null, 'same day');
    assert.equal(ask(session(14, answered)), 14);
    assert.equal(ask(session(80, answered)), null, 'too long ago');
    assert.equal(ask(session(14, { ...answered, after24h: {} })), null, 'already answered');
    assert.equal(ask(session(14, undefined)), null, 'old session without a pain answer');
    assert.equal(ask(session(2, answered), session(20, answered)), null, 'newer session already done');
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
