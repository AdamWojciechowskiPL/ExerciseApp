'use strict';

// Zarządzanie bazą ćwiczeń: uprawnienia, walidacja, plan i usuwanie, na prawdziwym handlerze i zaślepionej bazie.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_clinical_harness.js');
const { buildRecord, findRecordErrors, checkProgression, findClinicalWarnings, buildExerciseId } = H.fn('_exercise-record.js');
const { findSvgProblem } = H.fn('_exercise-svg.js');
const dictionary = H.app('shared/exercise-dictionary.js');
const { KNOWN_POSITIONS } = H.app('shared/clinical-core/index.js');

const OWNER = 'auth0|owner';
const PLANK = 'plankForearm';
const VERSION = '2026-12-27 10:00:00.123456+00';
const SVG = '<svg viewBox="0 0 10 10"><circle r="2"><animate attributeName="r" dur="2s"/></circle></svg>';

// Zestaw testowy nie zawiera opisów ani dat.
const CATALOG = H.EXERCISES.map((ex) => ({ ...ex, description: ex.description || 'Opis.', updated_at: VERSION }));
const dayOf = (n) => new Date(Date.now() + n * 86400000).toISOString().split('T')[0];
const planned = (id, sets, reps, extra) => ({ ...H.byId[id], sets, reps_or_time: reps, ...extra });
const day = (n, main) => ({ date: dayOf(n), type: 'workout', intensity: 'normal', warmup: [], main, cooldown: [], estimatedDurationMin: 30 });

const settingsWith = (main, wizard = {}) => ({
    wizardData: H.wizard({ pain_locations: [], pain_intensity: 0, daily_impact: 0, ...wizard }),
    dynamicPlanData: { id: 'rolling-old', meta: {}, days: [day(-1, main), day(0, main), { date: dayOf(1), type: 'rest' }, day(2, main)] }
});
const defaultPlan = () => [planned(PLANK, '3', '30 s'), planned('birdDog', '2', '8/str.')];

function setUp({ settings = settingsWith(defaultPlan()), userId = OWNER, ownerId = OWNER, ...rest } = {}) {
    H.resetDb({ exercises: CATALOG, settings, ...rest });
    H.auth.userId = userId;
    process.env.GARMIN_OWNER_USER_ID = ownerId;
}
const get = (id) => H.call('manage-exercise', null, 'GET', { id });
const create = (exercise, extra) => H.call('manage-exercise', { exercise, ...extra }, 'POST');
const update = (id, exercise, extra) => H.call('manage-exercise', { id, version: VERSION, exercise, ...extra }, 'PUT');
const remove = (id, name = H.byId[id].name, version = stored(id)?.updated_at) => H.call('manage-exercise', { id, name, version }, 'DELETE');
const stored = (id) => H.db.exercises.find((ex) => ex.id === id);
const planEntry = (id, dayIndex = 1) => H.db.settings.dynamicPlanData.days[dayIndex].main.find((ex) => ex.id === id);

const NEW = {
    name: 'Side Plank Reach', description: 'Podeprzyj się bokiem i sięgnij ręką pod tułów.', category_id: 'core_anti_lateral_flexion',
    difficulty_level: 3, equipment: ['Exercise mat'], max_recommended_reps: 10, max_recommended_duration: null, is_unilateral: true,
    default_tempo: '3-1-3: Ruch powolny, biodra wysoko.', conditioning_style: 'none', metabolic_intensity: 2,
    position: 'side_lying', primary_plane: 'frontal', spine_motion_profile: 'neutral', spine_load_level: 'low', knee_load_level: 'low',
    shoulder_load_level: 'medium', impact_level: 'low', is_foot_loading: false, overhead_required: false,
    goal_tags: ['stability'], pain_relief_zones: ['low_back']
};
const errorFields = (exercise) => findRecordErrors(buildRecord(exercise), { isAnimationChanged: true }).map((error) => error.field);

test('only the verified owner gets in; nothing is written for anyone else', async () => {
    for (const [access, status] of [[{ userId: '' }, 401], [{ userId: 'auth0|other' }, 403], [{ ownerId: '' }, 403], [{ userId: '', ownerId: '' }, 401]]) {
        setUp(access);
        for (const response of [await get(PLANK), await create(NEW), await update(PLANK, { name: 'X' }), await remove(PLANK)]) {
            assert.equal(response.status, status);
        }
        assert.deepEqual(H.db.writes, []);
        assert.deepEqual(H.auth.options, { allowDevHeader: false }, 'nagłówek deweloperski nie może zastąpić tokenu');
    }
});

test('ownership does not depend on the Garmin uploader being configured', async () => {
    setUp();
    delete process.env.GARMIN_UPLOADER_URL;
    assert.equal((await H.call('get-or-create-user-data', null, 'GET')).body.isOwner, true);
    H.auth.userId = 'auth0|other';
    assert.equal((await H.call('get-or-create-user-data', null, 'GET')).body.isOwner, false);
});

test('every catalogue exercise passes validation, apart from two with unreadable phase tempos', () => {
    const invalid = CATALOG.filter((ex) => findRecordErrors(buildRecord({}, ex)).length > 0);
    assert.deepEqual(invalid.map((ex) => ex.id), ['deepCervicalFlexorEnduranceTest', 'frontFootElevatedSplitSquat']);
    assert.ok(invalid.flatMap((ex) => findRecordErrors(buildRecord({}, ex))).every(({ field }) => field.startsWith('tempo_')));
    for (const ex of CATALOG) {
        const { errors, warnings } = checkProgression(ex.id, buildRecord({}, ex), CATALOG.filter((other) => other.id !== ex.id));
        assert.deepEqual([errors, warnings], [[], []], ex.id);
    }
});

test('the dictionary matches the positions known to the clinical rules', () => {
    assert.deepEqual(Object.keys(dictionary.OPTIONS.position).sort(), [...KNOWN_POSITIONS].sort());
});

test('an empty form lists every mandatory clinical field instead of assuming safe values', () => {
    const missing = errorFields({});
    for (const field of ['name', 'description', 'category_id', 'max_recommended_reps', 'default_tempo', 'position', 'spine_motion_profile',
        'spine_load_level', 'knee_load_level', 'shoulder_load_level', 'impact_level', 'is_foot_loading', 'overhead_required', 'metabolic_intensity']) {
        assert.ok(missing.includes(field), field);
    }
    assert.deepEqual(errorFields(NEW), []);
});

test('invalid values are refused with the field they belong to', () => {
    const cases = {
        max_recommended_reps: { max_recommended_duration: 30 },
        default_tempo: { default_tempo: 'wolno' },
        tempo_rehab: { tempo_rehab: 'Izometria: trzymaj 30 s' },
        knee_flexion_max_deg: { knee_load_level: 'high' },
        recommended_interval_sec: { conditioning_style: 'interval' },
        position: { position: 'flying' },
        overhead_required: { overhead_required: 'false' },
        difficulty_level: { difficulty_level: 6 },
        pain_relief_zones: { pain_relief_zones: ['elbow'] },
        name: { name: '<img src=x>' },
        youtube_url: { youtube_url: 'javascript:alert(1)' },
        garmin_category: { garmin_category: 999 },
        garmin_exercise: { garmin_category: 5, garmin_exercise: 999 },
        animation_svg: { animation_svg: '<svg><script>1</script></svg>' }
    };
    for (const [field, change] of Object.entries(cases)) assert.deepEqual(errorFields({ ...NEW, ...change }), [field]);
    assert.deepEqual(errorFields({ ...NEW, garmin_exercise: 3 }), ['garmin_exercise'], 'ćwiczenie Garmina bez kategorii');
    for (const name of ['...', 5, { a: 1 }, 'Plank\u0000']) assert.deepEqual(errorFields({ ...NEW, name }), ['name'], String(name));
    for (const tempo of ['99-1-1: wolno', '3-1-12: wolno']) assert.deepEqual(errorFields({ ...NEW, default_tempo: tempo }), ['default_tempo'], tempo);
    assert.deepEqual(errorFields({ ...NEW, default_tempo: '0-0-0: Oddychaj spokojnie.' }), []);
});

test('no field accepts a value of a wrong type', () => {
    for (const field of Object.keys(dictionary.FIELDS)) {
        const extra = { recommended_interval_sec: { conditioning_style: 'interval' }, garmin_exercise: { garmin_category: 5 } }[field];
        const record = buildRecord({ ...NEW, ...extra, [field]: { a: 1 } });
        const errors = [...findRecordErrors(record, { isAnimationChanged: true }), ...checkProgression('new', record, CATALOG).errors];
        assert.ok(errors.some((error) => error.field === field), field);
    }
});

test('a name must be unique, but an untouched one is not checked again', async () => {
    setUp();
    const taken = await create({ ...NEW, name: ` ${H.byId[PLANK].name.toUpperCase()} ` });
    assert.deepEqual([taken.status, taken.body.errors[0].field], [422, 'name']);
    assert.equal((await update('birdDog', { name: H.byId[PLANK].name })).status, 422);
    assert.equal((await update('birdDog', { name: 'Bird Dog 2' })).status, 200);
    setUp();
    H.db.exercises.find((ex) => ex.id === 'birdDog').name = H.byId[PLANK].name;
    assert.equal((await update('birdDog', { description: 'Nowy opis.' })).status, 200);
});

test('equipment and intervals are stored the way the rest of the app expects them', () => {
    assert.deepEqual(buildRecord({ equipment: [] }).equipment, ['none']);
    assert.deepEqual(buildRecord({ equipment: ['none', 'exercise mat'] }).equipment, ['Exercise mat']);
    const interval = { work: 30, rest: 15 };
    assert.deepEqual(buildRecord({ conditioning_style: 'interval', recommended_interval_sec: interval }).recommended_interval_sec, interval);
    assert.equal(buildRecord({ conditioning_style: 'none', recommended_interval_sec: interval }).recommended_interval_sec, null);
});

test('only drawing elements without scripts or outside links pass as an animation', () => {
    assert.equal(findSvgProblem(SVG), null);
    assert.equal(findSvgProblem(`<?xml version="1.0"?><!-- opis -->${SVG}`), null);
    assert.equal(findSvgProblem('<svg><defs><path id="a"/></defs><use href="#a"/><g fill="url(#a)"/></svg>'), null);
    const unsafe = [
        'tekst', '<svg><g>', '<svg><script>1</script></svg>', '<svg><foreignObject/></svg>', '<svg><image href="#a"/></svg>',
        '<svg onload="x()"></svg>', '<svg/onload=x()></svg>', '<svg><use href="https://x.pl/a.svg#a"/></svg>', '<svg><use xlink:href=\'//x.pl\'/></svg>',
        '<svg><a href="#a"/></svg>', '<svg><style>@import "x.css";</style></svg>', '<svg><g fill="url(https://x.pl)"/></svg>',
        '<svg><set attributeName="href" to="https://x.pl"/></svg>', '<!DOCTYPE svg [<!ENTITY a "b">]><svg></svg>', `<svg>${'x'.repeat(210000)}</svg>`
    ];
    for (const svg of unsafe) assert.ok(findSvgProblem(svg), svg.slice(0, 60));
});

test('an animation cannot restyle the app, hide an address behind an encoding or break the XML', () => {
    const inSvg = (content) => `<svg viewBox="0 0 10 10">${content}</svg>`;
    const unsafe = [
        '<style>body{display:none}</style>', '<g style="position:fixed"/>', '<g class="hidden"/>', '<set attributeName="class" to="hidden"/>',
        '<path fill="&#117;rl(https://x.pl/a)"/>', '<path fill="&#x75;rl(//x.pl/a)"/>', '<path fill="u\\72l(a.svg)"/>', '<path fill="url(a.svg#b)"/>', '<path fill="image-set(\'a\' 1x)"/>',
        '<use href="#a"><set attributeName="hre&#102;" to="a.svg#b"/></use>', '<use href="&#104;ttps://x.pl"/>', '<g &#111;nclick="x"/>',
        '<g><path></svg>', '<g><path></g></path>', '<path d=M0/>', '<path d="a" d="b"/>', '<path d="a"fill="b"/>', '<g xlink:href="#a"/>', '<Path/>',
        '<title>&nbsp;</title>', '<title>a & b</title>', '<title>&#0;</title>', '<desc><title>a</title></desc>', '<!--><script>1</script>-->', '<![CDATA[a]]>', '<g id="a"/><g id="a"/>',
        '<set ATTRIBUTENAME="href" to="a.svg"/>', '<set attributename="class" to="hidden"/>',
        '<g xmlns:a="u" a:b="1"/>', '<g xmlns:xml="u"/>', '<g xmlns:xmlns="u"/>', '<g xmlns:xlink="u"/>', '<g xmlns="http://www.w3.org/1999/xhtml"/>'
    ].map(inSvg);
    for (const svg of [...unsafe, `${inSvg('')}${inSvg('')}`, `${inSvg('')}tekst`, `a${inSvg('')}`, `\u00a0${inSvg('')}`, `<?xml bzdura?>${inSvg('')}`, `<?xml version="1.0" encoding="utf-16"?>${inSvg('')}`]) assert.ok(findSvgProblem(svg), svg);

    const safe = [
        '<title>Ćwiczenie &quot;A&quot; &amp; B &#62; C</title>', '<g fill="url( \'#a\' )" transform="rotate(10 5 5) translate(1,2)"/>',
        '<path d="M0 0 L5 5"><animate attributeName="d" values="M0 0;M1 1" keyTimes="0;1" dur="3s" repeatCount="indefinite"/></path>'
    ].map(inSvg);
    safe.push(`<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n${inSvg('')}`);
    safe.push('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><path id="a"/><use xlink:href="#a"/></svg>');
    for (const svg of safe) assert.equal(findSvgProblem(svg), null, svg);
});

test('a new exercise gets a readable id that never reuses someone else\'s history', async () => {
    assert.equal(buildExerciseId('Łydki: wspięcie (ścisłe)'), 'lydkiWspiecieScisle');
    setUp({ sessions: [{ completed_at: dayOf(-3), session_data: { sessionLog: [{ exerciseId: 'sidePlankReach2' }] } }] });
    assert.deepEqual([(await create(NEW)).body.id, (await create({ ...NEW, name: 'Side Plank: Reach' })).body.id], ['sidePlankReach', 'sidePlankReach3']);
    assert.equal(stored('sidePlankReach').intended_pain_response, 'painfree');
    const bad = await create({ ...NEW, position: null });
    assert.deepEqual([bad.status, bad.body.errors.map((e) => e.field)], [422, ['position']]);
});

test('progressions: missing target, self-reference and loops are refused; a jump needs confirmation', async () => {
    setUp();
    const target = H.EXERCISES.find((ex) => ex.next_progression_id);
    assert.equal((await create({ ...NEW, next_progression_id: 'nope' })).status, 422);
    assert.equal((await update(PLANK, { next_progression_id: PLANK })).status, 422);
    const loop = await update(target.next_progression_id, { next_progression_id: target.id });
    assert.match(loop.body.errors[0].message, /pętlę/);

    const jump = { ...NEW, difficulty_level: 1, next_progression_id: H.EXERCISES.find((ex) => ex.difficulty_level === 4).id };
    const refused = await create(jump);
    assert.equal(refused.status, 422);
    assert.match(refused.body.warnings[0], /poziom trudności 1 → 4/);
    assert.equal(stored('sidePlankReach'), undefined);
    assert.equal((await create(jump, { acceptWarnings: true })).status, 201);
});

test('contradicting clinical fields need confirmation, but only when they were just changed', async () => {
    const suspicious = CATALOG.filter((ex) => findClinicalWarnings(buildRecord({}, ex)).length > 0).map((ex) => ex.id);
    assert.deepEqual(suspicious, ['hangingLegRaise'], 'zwis: pozycja stojąca bez obciążenia stopy');

    setUp();
    const cases = [{ position: 'standing' }, { impact_level: 'medium' }, { spine_motion_profile: 'lumbar_rotation_loaded', tolerance_tags: ['ok_for_flexion_intolerant'] }];
    for (const change of cases) {
        const refused = await create({ ...NEW, ...change });
        assert.deepEqual([refused.status, refused.body.warnings?.length], [422, 1], JSON.stringify(change));
    }
    assert.equal(stored('sidePlankReach'), undefined);
    assert.equal((await create({ ...NEW, ...cases[0] }, { acceptWarnings: true })).status, 201);
    assert.equal((await update('hangingLegRaise', { description: 'Nowy opis.' })).status, 200);
});

test('changing a description updates the plan from today on and leaves doses alone', async () => {
    setUp();
    const before = structuredClone(H.db.settings.dynamicPlanData);
    const { status, body } = await update(PLANK, { name: 'Plank', description: 'Nowy opis.' });
    assert.equal(status, 200);
    assert.notEqual(body.plan.id, 'rolling-old');
    for (const index of [1, 3]) {
        const entry = planEntry(PLANK, index);
        assert.deepEqual([entry.name, entry.description, entry.sets, entry.reps_or_time], ['Plank', 'Nowy opis.', '3', '30 s']);
    }
    assert.deepEqual(H.db.settings.dynamicPlanData.days[0], before.days[0], 'miniony dzień bez zmian');
    assert.equal(stored(PLANK).spine_load_level, H.byId[PLANK].spine_load_level, 'pola spoza żądania zostają');
});

test('a lower maximum shortens the planned dose, a new unit converts it', async () => {
    setUp();
    assert.equal((await update(PLANK, { max_recommended_duration: 20 })).status, 200);
    assert.deepEqual([planEntry(PLANK).sets, planEntry(PLANK).reps_or_time], ['3', '20 s']);
    setUp();
    await update(PLANK, { max_recommended_duration: null, max_recommended_reps: 12 });
    assert.match(planEntry(PLANK).reps_or_time, /^\d+$/);
});

test('an exercise that stops being allowed leaves the plan', async () => {
    setUp({ settings: settingsWith(defaultPlan(), { physical_restrictions: ['no_high_impact'] }) });
    assert.equal((await update(PLANK, { impact_level: 'high' })).body.isRemovedFromPlan, true);
    assert.equal(planEntry(PLANK), undefined);
    assert.equal(planEntry(PLANK, 3), undefined);
    assert.ok(planEntry('birdDog'));
});

test('a description fix does not remove an exercise that was excluded before the edit', async () => {
    setUp({ settings: settingsWith(defaultPlan(), { equipment_available: [] }) });
    assert.equal((await update(PLANK, { description: 'Nowy opis.' })).body.isRemovedFromPlan, false);
    assert.equal(planEntry(PLANK).description, 'Nowy opis.');
});

test('an edit based on an outdated version is refused', async () => {
    setUp();
    const response = await update(PLANK, { name: 'Plank' }, { version: '2026-12-27 10:00:00.123+00' });
    assert.deepEqual([response.status, response.body.code], [409, 'conflict']);
    assert.equal(stored(PLANK).name, H.byId[PLANK].name);
    assert.equal((await update('nope', { name: 'X' })).status, 404);
});

test('an untouched animation is neither checked nor lost; a changed one is checked', async () => {
    setUp({ exercises: CATALOG.map((ex) => (ex.id === PLANK ? { ...ex, animation_svg: '<svg><image/></svg>' } : ex)) });
    assert.equal((await update(PLANK, { name: 'Plank' })).status, 200);
    assert.equal(stored(PLANK).animation_svg, '<svg><image/></svg>');
    const changed = await H.call('manage-exercise', { id: PLANK, version: stored(PLANK).updated_at, exercise: { animation_svg: '<svg><image href="#"/></svg>' } }, 'PUT');
    assert.equal(changed.body.errors[0].field, 'animation_svg');
});

test('reading an exercise also tells what deleting it would affect', async () => {
    setUp({ sessions: [{ completed_at: dayOf(-3), session_data: { sessionLog: [{ exerciseId: PLANK }] } }] });
    const { status, body } = await get(PLANK);
    assert.equal(status, 200);
    assert.deepEqual([body.version, body.planDays, body.sessionCount, body.exercise.name], [VERSION, 2, 1, H.byId[PLANK].name]);
    assert.equal((await get('nope')).status, 404);
});

test('deleting needs the exact name, unlinks progressions, cleans every user and replaces it in the plan', async () => {
    setUp();
    const id = H.EXERCISES.find((ex) => ex.next_progression_id).next_progression_id;
    H.db.settings = settingsWith([planned(id, '3', '10'), planned('birdDog', '2', '8/str.')]);
    assert.equal((await remove(id, 'inna nazwa')).status, 400);
    assert.ok(stored(id));

    H.db.writes = [];
    const { status, body } = await remove(id);
    assert.equal(status, 200);
    assert.equal(stored(id), undefined);
    assert.ok(H.db.exercises.every((ex) => ex.next_progression_id !== id));
    assert.ok(body.plan.days.slice(1).every((d) => !(d.main || []).some((ex) => ex.id === id)));
    for (const table of ['user_exercise_limit_events', 'user_exercise_preferences', 'user_exercise_stats', 'user_plan_overrides', 'user_exercise_blacklist']) {
        assert.ok(H.db.writes.some(({ q, params }) => q.startsWith(`DELETE FROM ${table} `) && params.length === 1 && params[0] === id), table);
    }
});

test('an exercise changed in the meantime is not deleted', async () => {
    setUp();
    const { version } = (await get(PLANK)).body;
    assert.equal((await update(PLANK, { description: 'Zmiana z drugiej karty.' })).status, 200);
    H.db.writes = [];
    for (const stale of [version, null]) {
        const { status, body } = await remove(PLANK, H.byId[PLANK].name, stale);
        assert.deepEqual([status, body.code], [409, 'conflict']);
    }
    assert.ok(stored(PLANK));
    assert.ok(!H.db.writes.some(({ q }) => q.startsWith('DELETE')));
    assert.equal((await remove(PLANK)).status, 200);
});

test('a table that still uses the exercise stops the deletion and is named', async () => {
    setUp();
    H.db.deleteError = Object.assign(new Error('fk'), { code: '23503', table: 'day_exercises' });
    const { status, body } = await remove(PLANK);
    assert.equal(status, 409);
    assert.match(body.error, /day_exercises/);
});

test('a training done before the deletion still saves, and statistics still recalculate', async () => {
    setUp();
    await remove(PLANK);
    H.db.writes = [];
    const log = (id) => ({ exerciseId: id, name: H.byId[id].name, status: 'completed', currentSet: 1, totalSets: 1, reps_or_time: '10', duration: 40 });
    const saved = await H.call('save-session', {
        planId: 'p', startedAt: new Date(Date.now() - 3600000).toISOString(), completedAt: new Date().toISOString(),
        feedback: { type: 'pain_monitoring', schema_version: 1, during: { max_nprs: 1 } }, sessionLog: [log(PLANK), log('birdDog')],
        exerciseRatings: [{ exerciseId: PLANK, action: 'like' }, { exerciseId: 'birdDog', action: 'like' }]
    });
    assert.equal(saved.status, 201);
    const touched = H.db.writes.filter(({ q }) => /^INSERT INTO user_exercise_(stats|preferences|limit_events)/.test(q)).map(({ params }) => params[1]);
    assert.ok(touched.includes('birdDog'));
    assert.ok(!touched.includes(PLANK));
    assert.equal((await H.call('update-preference', { exerciseId: PLANK, action: 'like' })).status, 404);
});
