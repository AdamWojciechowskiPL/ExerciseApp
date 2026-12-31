// netlify/functions/_training-streak.js
'use strict';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_SCHEDULE_PATTERN = [1, 3, 5]; // jak w generate-plan/engine.js

const toISO = (date) => new Date(date).toISOString().split('T')[0];

/** Dni treningowe według obecnych ustawień, bez dni zamienionych na wolne. Zwraca funkcję (data ISO) => boolean. */
function createPlannedDayCheck(settings) {
    const wizard = settings?.wizardData || {};
    const pattern = wizard.schedule_pattern?.length ? wizard.schedule_pattern.map(Number) : DEFAULT_SCHEDULE_PATTERN;
    const restDates = new Set(wizard.forced_rest_dates || []);
    (settings?.dynamicPlanData?.days || []).forEach((day) => { if (day.type === 'rest') restDates.add(day.date); });
    return (iso) => pattern.includes(new Date(iso).getUTCDay()) && !restDates.has(iso);
}

function countMissedBetween(olderISO, newerISO, isPlanned) {
    let missed = 0;
    for (let time = Date.parse(olderISO) + DAY_MS; time < Date.parse(newerISO); time += DAY_MS) {
        if (isPlanned(toISO(time))) missed++;
    }
    return missed;
}

/**
 * Liczba kolejnych dni z treningiem bez opuszczenia planu. Planowy odpoczynek nie przerywa serii.
 * Trening w dniu spoza planu odrabia jeden opuszczony dzień, wcześniejszy albo następny.
 */
function calculateStreak(dates, settings, now = new Date()) {
    const isPlanned = createPlannedDayCheck(settings);
    const today = toISO(now);
    const trainedDays = [...new Set((dates || []).map(toISO))].sort();

    let streak = 0;
    let spare = 0; // trening ponad plan, który może zastąpić opuszczony dzień
    let previous = null;
    const balanceOn = (iso) => spare + (isPlanned(iso) ? 0 : 1) - (previous ? countMissedBetween(previous, iso, isPlanned) : 0);

    for (const day of trainedDays) {
        const balance = balanceOn(day);
        streak = balance < 0 ? 1 : streak + 1;
        spare = Math.min(1, Math.max(0, balance));
        previous = day;
    }
    if (!previous) return 0;
    return previous >= today || balanceOn(today) >= 0 ? streak : 0;
}

async function loadStreak(client, userId, dates) {
    const { rows } = await client.query('SELECT settings FROM user_settings WHERE user_id = $1', [userId]);
    return calculateStreak(dates, rows[0]?.settings);
}

module.exports = { calculateStreak, loadStreak };
