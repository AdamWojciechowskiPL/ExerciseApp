'use strict';

// Atlas: grupy, filtry i treść karty na pełnej bazie ćwiczeń, z minimalną atrapą okna.
const test = require('node:test');
const assert = require('node:assert/strict');
const { register } = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { EXERCISES } = require('./_clinical_harness.js');

const remoteImportStub = `export async function resolve(specifier, context, next) {
    return specifier.startsWith('https:') ? { url: 'data:text/javascript,export{}', shortCircuit: true } : next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(remoteImportStub)}`);
const emptyElement = () => ({ classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: {}, addEventListener() {}, appendChild() {} });
globalThis.window = globalThis;
globalThis.addEventListener ??= () => {};
globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: emptyElement, addEventListener() {}, body: emptyElement() };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const load = (file) => import(pathToFileURL(path.resolve(__dirname, '..', file)).href);

async function setUp(overrides = {}) {
    const [{ state }, filters, card] = await Promise.all([load('state.js'), load('ui/screens/libraryFilters.js'), load('ui/screens/libraryCard.js')]);
    const exerciseLibrary = Object.fromEntries(EXERCISES.map((ex) => [ex.id, {
        name: ex.name, description: 'Opis.', categoryId: ex.category_id, equipment: ex.equipment, difficultyLevel: ex.difficulty_level, goalTags: ex.goal_tags,
        position: ex.position, maxReps: ex.max_recommended_reps, maxDuration: ex.max_recommended_duration, defaultTempo: ex.default_tempo, isUnilateral: ex.is_unilateral,
        spineLoadLevel: ex.spine_load_level, kneeLoadLevel: ex.knee_load_level, shoulderLoadLevel: ex.shoulder_load_level, impactLevel: ex.impact_level, isAllowed: true
    }]));
    Object.assign(state, { exerciseLibrary, userPreferences: {}, exerciseLimits: {}, blacklist: [], overrides: {}, isOwner: false, ...overrides });
    const find = (query = {}) => filters.findExercises({ scope: 'all', search: '', ...query, filters: { ...filters.emptyFilters(), ...query.filters } });
    const render = (id, view = { isOpen: true, isMenuOpen: true }) => card.renderExerciseRow({ id, ...state.exerciseLibrary[id] }, view);
    return { state, filters, find, ids: (query) => find(query).map(({ id }) => id), render };
}

test('every category of the catalogue belongs to a body area and no exercise is lost by grouping', async () => {
    const { filters, find } = await setUp();
    const categories = Object.keys(globalThis.__ExerciseDictionary.OPTIONS.category_id);
    assert.deepEqual(categories.filter((categoryId) => filters.getArea({ categoryId }).id === 'other'), []);
    const groups = filters.groupExercises(find(), 'name');
    assert.equal(groups.length, 9);
    assert.equal(groups.flatMap((group) => group.exercises).length, EXERCISES.length);
});

test('search understands Polish names of categories and equipment, with or without diacritics', async () => {
    const { ids } = await setUp();
    assert.ok(ids({ search: 'przeciw rotacji' }).includes('birdDog'));
    assert.deepEqual(ids({ search: 'łydki' }), ids({ search: 'LYDKI' }));
    assert.ok(ids({ search: 'bird mata' }).includes('birdDog'));
    assert.deepEqual(ids({ search: 'nie ma takiego' }), []);
});

test('scopes separate what is allowed, everything and what the user hid', async () => {
    const { state, ids } = await setUp({ blacklist: ['birdDog'] });
    state.exerciseLibrary.plankForearm.isAllowed = false;
    assert.ok(!ids({ scope: 'mine' }).some((id) => ['birdDog', 'plankForearm'].includes(id)));
    assert.equal(ids({ scope: 'mine' }).length, EXERCISES.length - 2);
    assert.deepEqual(ids({ scope: 'hidden' }), ['birdDog']);
});

test('filters combine: any choice within a group, all groups together', async () => {
    const limits = { birdDog: { reps: { ceiling: { set: 8, total: 16 } } }, plankForearm: { sec: { ceiling: { set: 30, total: 60 } } } };
    const { find, ids } = await setUp({ userPreferences: { birdDog: { score: 12 } }, exerciseLimits: limits });
    assert.deepEqual(ids({ filters: { only: ['limited'] } }).sort(), ['birdDog', 'plankForearm']);
    assert.deepEqual(ids({ filters: { only: ['limited', 'favorites'] } }), ['birdDog']);
    const found = find({ filters: { equipment: ['dumbbells', 'kettlebells'], level: ['2', '3'] } });
    assert.ok(found.length > 0);
    assert.ok(found.every((ex) => [2, 3].includes(ex.difficultyLevel) && ex.equipment.some((item) => /dumbbells|kettlebells/i.test(item))));
    assert.ok(find({ filters: { equipment: ['bare'] } }).every((ex) => ex.equipment.every((item) => /none|mat$/i.test(item))));
});

test('unavailable exercises close their group whatever the order', async () => {
    const { state, filters, find } = await setUp();
    state.exerciseLibrary.abWheelRollout.isAllowed = false;
    for (const sort of ['name', 'hardest']) assert.equal(filters.groupExercises(find(), sort)[0].exercises.at(-1).id, 'abWheelRollout', sort);
});

test('the card shows limits only when they exist, next to the catalogue maximum', async () => {
    const ceiling = { set: 8, total: 16 };
    const { render } = await setUp({ exerciseLimits: { birdDog: { reps: { ceiling, floor: { set: 5, total: 10, phase: 'strength' } } } } });
    const card = render('birdDog');
    assert.match(card, /Twoje limity[\s\S]*Najwyżej[\s\S]*8\u00a0powt\.[\s\S]*16\u00a0powt\.[\s\S]*Co najmniej<small>faza: Siła<\/small>[\s\S]*5\u00a0powt\.[\s\S]*na jedną stronę[\s\S]*12\u00a0powt\. w serii/);
    assert.match(render('birdDog', { isOpen: false }), /Najwyżej: seria 8\u00a0powt\., razem 16\u00a0powt\./);
    assert.doesNotMatch(render('plankForearm'), /Twoje limity/);
    assert.match(render('plankForearm'), /Maksimum w serii<\/span><b>\d+\u00a0s/);
});

test('the card names every load, the reason of exclusion and only the actions that make sense', async () => {
    const { state, render } = await setUp({ blacklist: ['deadBug'] });
    Object.assign(state.exerciseLibrary.birdDog, { kneeLoadLevel: 'high', spineLoadLevel: null, isAllowed: false, rejectionReason: 'severity_filter' });
    const card = render('birdDog');
    assert.match(card, /atlas-load high"><span>Kolana<\/span>.*<b>duże/);
    assert.match(card, /atlas-load unknown"><span>Kręgosłup<\/span>.*<b>brak danych/);
    assert.match(card, /Za intensywne przy obecnym bólu/);
    assert.match(card, /data-action="hide"/);
    assert.doesNotMatch(card, /data-action="(edit|restore|undo-variant|preview)"/);

    Object.assign(state, { isOwner: true, overrides: { birdDog: 'plankForearm' } });
    state.exerciseLibrary.birdDog.hasAnimation = true;
    assert.match(render('birdDog'), /data-action="preview"[\s\S]*data-action="undo-variant"[\s\S]*data-action="edit"/);
});
