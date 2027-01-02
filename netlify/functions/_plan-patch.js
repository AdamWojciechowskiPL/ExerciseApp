// netlify/functions/_plan-patch.js
'use strict';

/**
 * Poprawki w ułożonym już planie, od dzisiaj, bez generowania go od nowa: reszta planu
 * i ręczne zmiany użytkownika zostają. Zmieniony plan dostaje nowe id, więc stara kopia
 * z telefonu go nie nadpisze (save-settings.js przyjmuje tylko plan o tym samym id).
 */

const { prescribeForExercise, estimateSessionDurationSeconds } = require('./generate-plan/engine.js');
const { withLimits } = require('./_dose-limits.js');
const { isLimitable, replaceDose } = require('../../shared/dose-limits-core.js');

const SECTIONS = ['warmup', 'main', 'cooldown'];
const MAX_DIFFICULTY_OUTSIDE_MAIN = 2; // jak w generatorze dla rozgrzewki i wyciszenia
const OWN_DOSE_STYLES = ['interval', 'steady', 'amrap'];

const idOf = (ex) => String(ex.id || ex.exerciseId);
const today = () => new Date().toISOString().split('T')[0];
const exercisesOf = (day) => SECTIONS.flatMap((section) => day[section] || []);

const floorContextOf = (plan, day, lastDoneAt) => ({
    phaseId: plan.meta?.currentPhase,
    // Plany sprzed wersji 6.0.0 nie mają tych pól; wtedy dolnej granicy nie stosujemy.
    isLightDay: !day.intensity || day.intensity === 'light',
    isProtected: plan.meta?.isFloorProtected !== false,
    lastDoneAt
});

/** Dni treningowe od dzisiaj, w których jest to ćwiczenie. */
const planDaysWith = (plan, exerciseId) => (plan?.days || [])
    .filter((day) => day.type !== 'rest' && day.date >= today() && exercisesOf(day).some((ex) => idOf(ex) === String(exerciseId)));

const countPlanDays = (plan, exerciseId) => planDaysWith(plan, exerciseId).length;

/** change(ex, day, section) zwraca ćwiczenie (to samo albo nowe) lub null, gdy ma zniknąć. Wynik: czy coś się zmieniło. */
function updateExercise(plan, exerciseId, change) {
    let isChanged = false;
    for (const day of planDaysWith(plan, exerciseId)) {
        const secondsBefore = estimateSessionDurationSeconds(day, plan.meta, {});
        let isDayChanged = false;
        for (const section of SECTIONS) {
            day[section] = (day[section] || []).flatMap((ex) => {
                if (idOf(ex) !== String(exerciseId)) return [ex];
                const next = change(ex, day, section);
                if (JSON.stringify(next) !== JSON.stringify(ex)) isDayChanged = true;
                return next ? [next] : [];
            });
        }
        if (!isDayChanged) continue;
        isChanged = true;
        const addedMinutes = (estimateSessionDurationSeconds(day, plan.meta, {}) - secondsBefore) / 60;
        day.estimatedDurationMin = Math.max(1, Math.round((day.estimatedDurationMin || 0) + addedMinutes));
    }
    if (isChanged) plan.id = `rolling-${Date.now()}`;
    return isChanged;
}

function applyLimitsToPlan(plan, exerciseId, limits, lastDoneAt) {
    return updateExercise(plan, exerciseId, (ex, day) => withLimits(ex, limits, floorContextOf(plan, day, lastDoneAt)));
}

function buildReplacement(oldEx, newEx, section, { userData, ctx, phaseContext }, limits) {
    const rx = prescribeForExercise(newEx, section, userData, ctx, {}, 'fresh', userData.target_session_duration_min, 1, phaseContext, {}, 1);
    const entry = { ...newEx, ...rx };
    const hasOwnDose = OWN_DOSE_STYLES.includes(newEx.conditioning_style) || !isLimitable(entry) || !isLimitable(oldEx);
    const dose = hasOwnDose ? {} : replaceDose(oldEx, newEx, Number(userData.secondsPerRep) || undefined);
    return withLimits({ ...entry, ...dose }, limits);
}

/**
 * Podmienia ćwiczenie na pierwszego kandydata, którego nie ma jeszcze w danym dniu.
 * Gdy takiego nie ma, ćwiczenie znika z dnia. limitsById: limity dawki zamienników.
 */
function replaceInPlan(plan, exerciseId, candidates, clinicalState, limitsById = {}) {
    return updateExercise(plan, exerciseId, (ex, day, section) => {
        const taken = new Set(exercisesOf(day).map(idOf));
        const replacement = candidates.find((candidate) => !taken.has(idOf(candidate))
            && (section === 'main' || (candidate.difficulty_level || 1) <= MAX_DIFFICULTY_OUTSIDE_MAIN));
        return replacement ? buildReplacement(ex, replacement, section, clinicalState, limitsById[replacement.id]) : null;
    });
}

// Zmiana tych pól zmienia dawkę albo sposób prowadzenia ćwiczenia, a nie tylko jego opis.
const DOSE_FIELDS = [
    'max_recommended_duration', 'max_recommended_reps', 'is_unilateral', 'category_id', 'conditioning_style',
    'recommended_interval_sec', 'metabolic_intensity', 'default_tempo', 'tempos'
];

/** Przenosi do planu zmiany z bazy ćwiczeń. before i after: znormalizowane ćwiczenie przed edycją i po niej. */
function refreshInPlan(plan, before, after, clinicalState, limits) {
    const isDoseChanged = DOSE_FIELDS.some((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
    return updateExercise(plan, after.id, (ex, day, section) => (isDoseChanged
        ? buildReplacement({ ...ex, ...ex.plannedDose }, after, section, clinicalState, limits)
        : { ...ex, ...after }));
}

module.exports = { applyLimitsToPlan, countPlanDays, refreshInPlan, replaceInPlan };
