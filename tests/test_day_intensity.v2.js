'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_clinical_harness.js');
const intensity = H.app('netlify/functions/generate-plan/day-intensity.js');

const loadOf = (day) => intensity.sessionLoad(day, { preferencesMap: {}, paceMap: {}, userData: {} });
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

async function workouts(overrides = {}, plans = 6) {
    const days = [];
    for (let i = 0; i < plans; i++) {
        H.resetDb();
        const { status, body } = await H.call('generate-plan', H.wizard(overrides));
        assert.equal(status, 200);
        days.push(...body.plan.days.filter((day) => day.type === 'workout'));
    }
    return days;
}

test('light and hard days differ in load while the time stays the same', async () => {
    const days = await workouts();
    const light = days.filter((day) => day.title.includes('(Lekki)'));
    const hard = days.filter((day) => day.title.includes('(Mocny)'));
    assert.ok(light.length >= 3 && hard.length >= 3, `${light.length} lekkich, ${hard.length} mocnych`);
    assert.ok(mean(hard.map(loadOf)) > 1.25 * mean(light.map(loadOf)));
    assert.ok(Math.abs(mean(hard.map((d) => d.estimatedDurationMin)) - mean(light.map((d) => d.estimatedDurationMin))) < 2);
});

test('there are no hard days with severe pain', async () => {
    const days = await workouts({ pain_intensity: 8, daily_impact: 8 }, 3);
    assert.equal(days.filter((day) => day.title.includes('Mocny')).length, 0);
});

test('a hard day becomes an ordinary one when load must not grow, a light day stays', () => {
    assert.deepEqual(intensity.forWave(1.2, false), { wave: 1, loadTarget: 1, label: '', level: 'normal' });
    assert.deepEqual([0.85, 1, 1.15, 1.2].map((wave) => intensity.forWave(wave, true).level), ['light', 'normal', 'hard', 'hard']);
    assert.equal(intensity.forWave(1.2, true).label, ' (Mocny)');
    assert.equal(intensity.forWave(0.8, false).label, ' (Lekki)');
    assert.equal(intensity.forWave(0.9, true).label, '');
});

test('the title says light or hard only when the load really differs', () => {
    const hard = intensity.forWave(1.2, true);
    const light = intensity.forWave(0.8, true);
    assert.equal(intensity.labelFor(hard, 120, 100), ' (Mocny)');
    assert.equal(intensity.labelFor(hard, 105, 100), '');
    assert.equal(intensity.labelFor(hard, 80, 100), '');
    assert.equal(intensity.labelFor(light, 80, 100), ' (Lekki)');
    assert.equal(intensity.labelFor(light, 95, 100), '');
});

test('the draft closest to the target load wins', () => {
    let load = 50;
    assert.equal(intensity.pickDraft(() => ({ load: load += 10 }), 83).load, 80);
    load = 0;
    assert.equal(intensity.medianLoad(() => ({ load: load += 10 })), 55);
});
