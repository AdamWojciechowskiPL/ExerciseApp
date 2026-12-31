'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_clinical_harness.js');
const { calculateStreak } = H.app('netlify/functions/_training-streak.js');

// Grudzień 2026: 7 i 14 to poniedziałki.
const dec = (day) => new Date(Date.UTC(2026, 11, day, 10));
const settings = (schedule_pattern = [1, 3, 5], extra = {}) => ({ wizardData: { schedule_pattern, ...extra } });
const streak = (days, today, config = settings()) => calculateStreak(days.map(dec), config, dec(today));

test('planned rest days do not break the streak', () => {
    assert.equal(streak([7, 9, 11, 14], 14), 4);
    assert.equal(streak([14, 11, 9, 7, 7], 15), 4, 'kolejność i dwa treningi jednego dnia nie mają znaczenia');
    assert.equal(streak([7, 9, 11], 13), 3, 'weekend');
    assert.equal(streak([7, 9, 11], 14), 3, 'dzisiejszy trening jeszcze przed nami');
});

test('a skipped planned day breaks the streak', () => {
    assert.equal(streak([7, 11], 11), 1);
    assert.equal(streak([7, 9], 14), 0);
    assert.equal(streak([], 14), 0);
});

test('a session on another day makes up for one skipped day only', () => {
    assert.equal(streak([7, 10, 11], 11), 3, 'czwartek za środę');
    assert.equal(streak([7, 8, 11], 11), 3, 'wtorek za środę');
    assert.equal(streak([7], 10), 1, 'środę można jeszcze odrobić dziś');
    assert.equal(streak([7, 10, 14], 14), 1, 'czwartek nie zastąpi środy i piątku');
});

test('a day changed to rest does not break the streak', () => {
    assert.equal(streak([7, 11], 11, settings([1, 3, 5], { forced_rest_dates: ['2026-12-09'] })), 2);
    const withPlan = { ...settings(), dynamicPlanData: { days: [{ date: '2026-12-09', type: 'rest' }] } };
    assert.equal(streak([7, 11], 11, withPlan), 2);
});

test('training every day works as before, missing settings use the default schedule', () => {
    const daily = settings([0, 1, 2, 3, 4, 5, 6]);
    assert.equal(streak([7, 8, 9], 10, daily), 3);
    assert.equal(streak([7, 8, 9], 11, daily), 0);
    assert.equal(streak([7, 9, 11], 11, undefined), 3);
});

test('saving a session returns the streak counted with the saved schedule', async () => {
    const daysAgo = (n) => new Date(Date.now() - n * 86400000);
    const pattern = [daysAgo(0).getUTCDay(), daysAgo(3).getUTCDay()];
    H.resetDb({
        settings: { wizardData: H.wizard({ schedule_pattern: pattern }) },
        sessions: [{ session_id: 1, completed_at: daysAgo(3).toISOString(), session_data: { sessionLog: [] } }]
    });
    const now = daysAgo(0).toISOString();
    const res = await H.call('save-session', { planId: 'p1', startedAt: new Date(Date.now() - 1800000).toISOString(), completedAt: now, sessionLog: [] });
    assert.equal(res.status, 201);
    assert.equal(res.body.newStats.streak, 2);
});
