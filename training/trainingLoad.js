import { state } from '../state.js';
import '../shared/training-load-core.js';

/**
 * Obciążenie treningu do pokazania na ekranie. Wzór: shared/training-load-core.js.
 * Wagi są umowne (docs/obciazenie-treningu.md), więc wynik ma sens tylko w porównaniu
 * z innymi treningami tej samej osoby, a nie jako procent „maksimum”.
 */

const { exerciseEffort, setLoad, plannedLoad } = globalThis.__TrainingLoadCore;

const COMPARISON_DAYS = 28;
const MIN_SESSIONS_TO_COMPARE = 3;
const TYPICAL_MARGIN = 0.12;
const DAY_MS = 24 * 60 * 60 * 1000;

const idOf = (step) => step.exerciseId || step.id;
const paceOptions = () => ({ pace: state.exercisePace, defaultSecondsPerRep: state.settings.secondsPerRep });
const allExercises = (dayPlan) => [...(dayPlan?.warmup || []), ...(dayPlan?.main || []), ...(dayPlan?.cooldown || [])];

/** Wysiłek ćwiczenia w skali 1–10 na podstawie atrybutów z biblioteki i własnej oceny trudności. */
export function getExerciseEffort(exercise) {
    const preference = state.userPreferences[idOf(exercise)];
    return exerciseEffort(
        { ...exercise, ...state.exerciseLibrary[idOf(exercise)] },
        preference?.difficulty ?? preference?.difficultyRating
    );
}

export function calculateSessionLoad(session) {
    return (session?.sessionLog || [])
        .filter((entry) => entry.status === 'completed' && !entry.isRest)
        .reduce((sum, entry) => sum + setLoad(entry, getExerciseEffort(entry), paceOptions()), 0);
}

const plannedExerciseLoad = (exercise) => plannedLoad(exercise, getExerciseEffort(exercise), paceOptions());

export function calculatePlanLoad(dayPlan) {
    return allExercises(dayPlan).reduce((sum, exercise) => sum + plannedExerciseLoad(exercise), 0);
}

/** Ćwiczenia, które wnoszą do obciążenia najwięcej. */
export function getTopLoadExercises(dayPlan, count = 2) {
    return allExercises(dayPlan)
        .map((ex) => ({ name: ex.name, load: plannedExerciseLoad(ex) }))
        .sort((a, b) => b.load - a.load)
        .slice(0, count)
        .map((item) => item.name);
}

// Krótkie Bio-Protokoły zaniżałyby średnią zwykłych treningów.
const isPlanSession = (session) => /^(dynamic|rolling)-/.test(session.planId || '');

function getTypicalLoad(beforeDate) {
    const end = beforeDate.getTime();
    const loads = Object.values(state.userProgress || {}).flat()
        .filter((session) => {
            const time = new Date(session.completedAt).getTime();
            return isPlanSession(session) && time < end && time >= end - COMPARISON_DAYS * DAY_MS;
        })
        .map(calculateSessionLoad)
        .filter((load) => load > 0)
        .sort((a, b) => a - b);
    if (loads.length < MIN_SESSIONS_TO_COMPARE) return null;
    const middle = Math.floor(loads.length / 2);
    return loads.length % 2 ? loads[middle] : (loads[middle - 1] + loads[middle]) / 2;
}

/**
 * Opis do pokazania na ekranie. Pasek w połowie oznacza typowy trening z ostatnich 4 tygodni.
 * percent === null: za mało treningów do porównania.
 */
export function describeLoad(load, beforeDate = new Date()) {
    const typical = getTypicalLoad(beforeDate);
    const points = Math.round(load);
    if (!typical || load <= 0) return { points, percent: null, label: null, color: '#94a3b8', barWidth: 0 };

    const ratio = load / typical;
    const level = ratio > 1 + TYPICAL_MARGIN
        ? { label: 'Większe', color: '#fb923c' }
        : ratio < 1 - TYPICAL_MARGIN
            ? { label: 'Mniejsze', color: '#4ade80' }
            : { label: 'Typowe', color: '#0ea5e9' };
    return { points, percent: Math.round(ratio * 100), ...level, barWidth: Math.min(100, Math.round(ratio * 50)) };
}

export const describePlanLoad = (dayPlan) => describeLoad(calculatePlanLoad(dayPlan));

export function describeSessionLoad(session) {
    const load = calculateSessionLoad(session);
    return describeLoad(load, isPlanSession(session) ? new Date(session.completedAt) : new Date(0));
}
