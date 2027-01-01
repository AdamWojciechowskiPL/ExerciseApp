'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { requireApp } = require('./_test_helpers.v2');
const core = requireApp('shared/dose-limits-core.js');

const event = (kind, values = {}) => ({ kind, unit: 'sec', created_at: new Date().toISOString(), ...values });
const hardPlank = () => {
    const ceiling = core.ceilingAfterHard([60, 60, 40], 'sec');
    return event('hard', { sets: 3, set_value: ceiling.set, total_value: ceiling.total });
};
const fitted = (n, value, ceiling, unit = 'sec') => {
    const result = core.fitUnderCeiling(n, value, ceiling, unit);
    return `${result.n}x${result.value}`;
};
const plan = (sets, reps, extra = {}) => ({ id: 'plank', sets: String(sets), reps_or_time: reps, ...extra });
const doseOf = (result) => [result.sets, result.reps_or_time];

test('doses are read and written in every format used by the plan', () => {
    for (const text of ['45 s', '45 s/str.', '10', '10/str.', '10 min']) assert.equal(core.formatDose(core.parseDose(text)), text);
    assert.deepEqual([core.parseDose('2 min').value, core.parseDose('45 s/str.').perSide, core.parseDose('10').unit], [120, true, 'reps']);
    assert.equal(core.parseDose('MAX'), null);
});

test('a failed 3 x 60 s plank caps every later combination of sets and time', () => {
    const ceiling = core.ceilingAfterHard([60, 60, 40], 'sec');
    assert.deepEqual(ceiling, { set: 60, total: 140 });
    assert.deepEqual([fitted(3, 60, ceiling), fitted(3, 90, ceiling), fitted(4, 60, ceiling), fitted(2, 90, ceiling), fitted(2, 45, ceiling)],
        ['3x45', '3x45', '3x45', '2x60', '2x45']);
    assert.equal(core.ceilingAfterHard([57, 48], 'sec', 60).set, 55, 'zmierzony czas zaokrąglamy w dół');
});

test('for every dose: too hard lowers it, raising lifts it, and the ceiling always holds', () => {
    for (const [unit, step, min, max] of [['sec', 5, 10, 60], ['reps', 1, 3, 25]]) {
        for (let n = 1; n <= 5; n++) {
            for (let value = min; value <= max; value += step) {
                let ceiling = core.ceilingAfterHard(Array(n).fill(value), unit);
                let dose = core.fitUnderCeiling(n, value, ceiling, unit);
                const label = `${unit} ${n}x${value}`;
                if (n * value > min) assert.ok(dose.n * dose.value < n * value, label);
                for (let i = 0; dose.n * dose.value < n * value; i++) {
                    assert.ok(i < 10, `${label}: droga powrotna się kończy`);
                    ceiling = core.raiseCeiling(ceiling, dose.n, dose.value, unit);
                    const next = core.fitUnderCeiling(n, value, ceiling, unit);
                    assert.ok(next.n * next.value > dose.n * dose.value, `${label}: podniesienie musi zwiększyć dawkę`);
                    assert.ok(core.fitsUnder(next.n, next.value, ceiling), label);
                    dose = next;
                }
            }
        }
    }
});

test('the plank climbs back in three raises', () => {
    const events = [hardPlank()];
    const doses = [];
    for (let i = 0; i < 4; i++) {
        const { ceiling } = core.foldEvents(events).sec;
        const dose = core.fitUnderCeiling(3, 60, ceiling, 'sec');
        doses.push(`${dose.n}x${dose.value}`);
        events.push(event('raise', { sets: dose.n, set_value: dose.value, total_value: dose.n * dose.value }));
    }
    assert.deepEqual(doses, ['3x45', '3x50', '3x55', '3x60']);
});

test('an easy rating on a capped dose lifts the ceiling at once', () => {
    const before = core.foldEvents([hardPlank()]).sec.ceiling;
    const after = core.foldEvents([hardPlank(), event('easy', { sets: 3, set_value: 45, total_value: 135, phase: 'capacity' })]).sec;
    assert.equal(fitted(3, 60, before), '3x45');
    assert.equal(fitted(3, 60, after.ceiling), '3x50');
    assert.deepEqual([after.floor.set, after.floor.total], [45, 135]);
});

test('the newer rating wins and a repeated hard rating never loosens the ceiling', () => {
    const easy = event('easy', { sets: 3, set_value: 60, total_value: 180, phase: 'capacity' });
    assert.equal(core.foldEvents([easy, hardPlank()]).sec.floor, null);
    const looser = event('hard', { sets: 5, set_value: 60, total_value: 270 });
    assert.deepEqual(core.foldEvents([hardPlank(), looser]).sec.ceiling, { set: 60, total: 140 });
    const lighterEasy = event('easy', { sets: 2, set_value: 30, total_value: 60, phase: 'capacity' });
    assert.equal(core.foldEvents([easy, lighterEasy]).sec.floor.total, 180, 'łatwy lżejszy dzień nie obniża granicy');
});

test('manual changes, clearing and a ceiling above the exercise maximum', () => {
    const manual = event('manual', { sets: 1, set_value: 30, total_value: 60 });
    assert.deepEqual(core.foldEvents([hardPlank(), manual]).sec.ceiling, { set: 30, total: 60 });
    assert.equal(core.hasLimits(core.foldEvents([hardPlank(), { kind: 'clear' }])), false);
    assert.equal(core.foldEvents([hardPlank(), event('clear_ceiling')]).sec.ceiling, null);
    const huge = event('manual', { set_value: 60, total_value: 295 });
    const easy = event('easy', { sets: 5, set_value: 60, total_value: 300 });
    assert.equal(core.foldEvents([huge, easy], { sec: 60 }).sec.ceiling, null);
});

test('the floor works only in its phase, outside light days and protection, for 30 days', () => {
    const now = Date.now();
    const floor = { set: 40, total: 120, phase: 'capacity', at: new Date(now).toISOString() };
    const limits = { sec: { floor }, reps: {} };
    const lift = (context) => doseOf(core.applyLimits(plan(2, '30 s'), limits, { phaseId: 'capacity', now, ...context }));
    const untouched = ['2', '30 s'];
    assert.deepEqual(lift({}), ['3', '40 s']);
    assert.deepEqual(lift({ phaseId: 'strength' }), untouched);
    assert.deepEqual(lift({ isLightDay: true }), untouched);
    assert.deepEqual(lift({ isProtected: true }), untouched);
    assert.deepEqual(lift({ now: now + 31 * 86400000 }), untouched);
    assert.deepEqual(lift({ now: now + 31 * 86400000, lastDoneAt: new Date(now + 10 * 86400000) }), ['3', '40 s']);
    assert.deepEqual(doseOf(core.applyLimits(plan(2, '30 s'), limits)), untouched, 'bez kontekstu dolna granica nie działa');
});

test('limits respect sides, units, minutes and unlimited exercises', () => {
    const ceiling = { set: 10, total: 18 };
    const reps = { reps: { ceiling }, sec: {} };
    const sided = core.applyLimits(plan(4, '12/str.', { is_unilateral: true }), reps);
    assert.deepEqual(doseOf(sided), ['4', '9/str.'], 'cztery serie to dwie na stronę');
    assert.equal(sided.isCapped, true);
    assert.deepEqual(doseOf(core.applyLimits(plan(3, '60 s'), reps)), ['3', '60 s'], 'limit powtórzeń nie dotyczy czasu');
    assert.deepEqual(doseOf(core.applyLimits(plan(1, '10 min'), { sec: { ceiling: core.ceilingAfterHard([600], 'sec') } })), ['1', '9 min']);
    assert.deepEqual(doseOf(core.applyLimits(plan(3, '60 s', { category_id: 'breathing' }), { sec: { ceiling: { set: 20, total: 20 } } })), ['3', '60 s']);
});

test('performance: measured time, the weaker side and two occurrences', () => {
    const log = (currentSet, duration, extra = {}) => ({ name: 'Plank', currentSet, totalSets: 3, reps_or_time: '60 s', duration, status: 'completed', ...extra });
    const plank = core.describePerformance([log(1, 75), log(2, 60), log(3, 40)]);
    assert.deepEqual([plank.performed, plank.isComplete], [[60, 60, 40], true]);
    assert.deepEqual(core.describePerformance([log(1, 2), log(2, 50), log(3, 0, { status: 'skipped' })]).performed, [60, 50]);

    const side = (name, duration) => log(1, duration, { name: `Side Plank (${name})`, totalSets: 1 });
    assert.deepEqual(core.describePerformance([side('Lewa', 50), side('Prawa', 30)]).performed, [30]);

    const warmup = [log(1, 20, { reps_or_time: '20 s', totalSets: 2 }), log(2, 20, { reps_or_time: '20 s', totalSets: 2 })];
    assert.equal(core.describePerformance([...warmup, log(1, 60), log(2, 60), log(3, 60)]).n, 3);

    const oneSideSkipped = core.describePerformance([side('Lewa', 50), { ...side('Prawa', 0), status: 'skipped' }]);
    assert.deepEqual([oneSideSkipped.performed, oneSideSkipped.isComplete], [[50], false]);
    assert.equal(core.describePerformance([log(1, 0, { status: 'skipped' })]), null);
});

test('a dose is carried over to a replacement within its own maximum', () => {
    assert.equal(core.convertDose('45 s', { max_recommended_duration: 30 }), '30 s');
    assert.equal(core.convertDose('60 s', { maxReps: 12 }), '10');
    assert.equal(core.convertDose('10/str.', { maxDuration: 45 }), '45 s', 'zamiennik obustronny traci dopisek');
    assert.equal(core.convertDose('10', { maxReps: 8, isUnilateral: true }), '8/str.');
    assert.equal(core.convertDose('10', { categoryId: 'breathing', maxDuration: 300 }), '120 s');
});

test('a training counts as successful only near the ceiling', () => {
    const ceiling = { set: 60, total: 140 };
    const done = (n, value, extra = {}) => ({ unit: 'sec', n, value, proven: Array(n).fill(value), isComplete: true, wasCapped: false, ...extra });
    assert.equal(core.isSuccessfulUnder(done(3, 45), ceiling), true);
    assert.equal(core.isSuccessfulUnder(done(2, 30), ceiling), false);
    assert.equal(core.isSuccessfulUnder(done(2, 60, { wasCapped: true }), ceiling), true);
    assert.equal(core.isSuccessfulUnder(done(3, 45, { isComplete: false }), ceiling), false);
    assert.equal(core.isSuccessfulUnder(done(3, 45), null), false);
});

const timed = (durations, { target = '45 s', ...extra } = {}) => core.describePerformance(durations.map((duration, i) => ({
    name: 'Plank', status: 'completed', currentSet: i + 1, totalSets: durations.length, reps_or_time: target, duration, ...extra
})));

test('shortened sets are not a success, a second or two of difference is', () => {
    const isSuccess = (durations, extra) => core.isSuccessfulUnder(timed(durations, { limitedByCeiling: true, ...extra }), { set: 60, total: 140 });
    assert.equal(isSuccess([45, 44, 43]), true);
    assert.equal(isSuccess([0, 0, 0]), false, 'natychmiastowe „GOTOWE” to nie wykonana seria');
    assert.equal(isSuccess([45, 45, 0]), false);
    assert.equal(isSuccess([41, 41, 41]), true);
    assert.equal(isSuccess([40, 40, 40]), false);
    assert.equal(isSuccess([10, 10, 10]), false);
    assert.equal(isSuccess([3, 3, 3]), false, 'przypadkowe kliknięcie to nie wykonana seria');
    assert.equal(core.isSuccessfulUnder(timed([0, 5, 5], { target: '10' }), { set: 10, total: 30 }), true, 'powtórzeń nie mierzymy');

    const sides = (left, right) => core.describePerformance([['Lewa', left], ['Prawa', right]].map(([name, duration]) => (
        { name: `Side Plank (${name})`, status: 'completed', currentSet: 1, totalSets: 1, reps_or_time: '45 s', duration })));
    assert.equal(core.isSuccessfulUnder(sides(45, 20), { set: 45, total: 45 }), false, 'decyduje słabsza strona');
    assert.equal(core.isSuccessfulUnder(sides(45, 45), { set: 45, total: 45 }), true);
});

test('an easy rating proves only the dose that was performed', () => {
    assert.deepEqual(core.provenDose(timed([45, 45, 43])), { sets: 3, value: 45 });
    assert.deepEqual(core.provenDose(timed([20, 22, 20])), { sets: 3, value: 20 });
    assert.equal(core.provenDose(timed([3, 3, 3])), null);
    assert.equal(core.provenDose(timed([0, 0, 0])), null);
    assert.deepEqual(core.provenDose(timed([45, 45, 0])), { sets: 3, value: 30 }, 'suma nie większa od wykonanej');
    assert.deepEqual(core.provenDose(timed([30, 30], { target: '12' })), { sets: 2, value: 12 });
});

test('the floor never exceeds five sets or the exercise maximum', () => {
    const lift = (ex, unit, set, total) => {
        const limits = { sec: {}, reps: {} };
        limits[unit] = { floor: { set, total, phase: 'capacity', at: new Date().toISOString() } };
        return doseOf(core.applyLimits(ex, limits, { phaseId: 'capacity' }));
    };
    assert.deepEqual(lift(plan(3, '20 s', { maxDuration: 25 }), 'sec', 60, 300), ['5', '25 s']);
    assert.deepEqual(lift(plan(3, '10'), 'reps', 50, 150), ['5', '25']);
    assert.deepEqual(lift(plan(4, '10/str.', { is_unilateral: true, maxReps: 12 }), 'reps', 20, 200), ['10', '12/str.'], 'pięć serii na stronę');
    assert.deepEqual(lift(plan(6, '10', { maxReps: 12 }), 'reps', 12, 120), ['6', '12'], 'serii z planu nie ubywa');
});
