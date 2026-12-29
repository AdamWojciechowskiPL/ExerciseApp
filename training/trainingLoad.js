import { state } from '../state.js';
import { generateFlatExercises } from './flatPlanGenerator.js';
import { getExerciseProfile } from './exerciseProfile.js';

/**
 * Obciążenie treningu = suma po seriach: minuty pracy × wysiłek ćwiczenia (1–10).
 * Czas treningu jest zwykle stały, dlatego o różnicach decydują atrybuty ćwiczeń.
 * Wagi są umowne (docs/obciazenie-treningu.md), więc wynik ma sens tylko w porównaniu
 * z innymi treningami tej samej osoby, a nie jako procent „maksimum”.
 */

const EFFORT_BY_DIFFICULTY = [2, 4, 6, 8, 9];
const JOINT_LOAD_POINTS = { low: 0, medium: 0.75, high: 1.5 };
const METABOLIC_POINTS = 1;          // za każdy poziom intensywności metabolicznej powyżej 1
const OWN_RATING_POINTS = 1;         // „za trudne” podnosi, „za łatwe” obniża
const CALM_CATEGORIES = new Set(['breathing', 'muscle_relaxation']);
const NO_RESISTANCE_KINDS = new Set(['Mobilność', 'Rozciąganie']);
const NO_RESISTANCE_FACTOR = 0.6;

const COMPARISON_DAYS = 28;
const MIN_SESSIONS_TO_COMPARE = 3;
const TYPICAL_MARGIN = 0.12;
const DAY_MS = 24 * 60 * 60 * 1000;

const DEFAULT_SET_SECONDS = 30;
const DEFAULT_REPS = 10;
const MIN_SECONDS_PER_REP = 2;

const idOf = (step) => step.exerciseId || step.id;

/** Wysiłek ćwiczenia w skali 1–10 na podstawie atrybutów z biblioteki i własnej oceny trudności. */
export function getExerciseEffort(exercise) {
    const ex = { ...exercise, ...state.exerciseLibrary[idOf(exercise)] };
    if (CALM_CATEGORIES.has(ex.categoryId)) return 1;

    const level = Math.min(EFFORT_BY_DIFFICULTY.length, Math.max(1, parseInt(ex.difficultyLevel, 10) || 1));
    let effort = EFFORT_BY_DIFFICULTY[level - 1];
    effort += (Math.max(1, Number(ex.metabolicIntensity) || 1) - 1) * METABOLIC_POINTS;
    [ex.spineLoadLevel, ex.kneeLoadLevel, ex.shoulderLoadLevel, ex.impactLevel].forEach((joint) => {
        effort += JOINT_LOAD_POINTS[joint] || 0;
    });
    if (NO_RESISTANCE_KINDS.has(getExerciseProfile(ex).kind)) effort *= NO_RESISTANCE_FACTOR;

    const preference = state.userPreferences[idOf(exercise)];
    effort += (Number(preference?.difficulty ?? preference?.difficultyRating) || 0) * OWN_RATING_POINTS;
    return Math.min(10, Math.max(1, effort));
}

function secondsPerRep(step) {
    const measured = state.exercisePace?.[idOf(step)];
    if (measured) return measured;
    const tempo = String(step.tempo_or_iso || '').match(/(\d+)-(\d+)-(\d+)/);
    if (tempo) return Math.max(MIN_SECONDS_PER_REP, tempo.slice(1).reduce((sum, part) => sum + Number(part), 0));
    return state.settings.secondsPerRep || 6;
}

function setSeconds(step) {
    const target = String(step.reps_or_time || '').toLowerCase().replace(/\/str\.?|\s*stron.*/g, '').trim();
    const value = parseFloat(target.replace(',', '.'));
    if (target.includes('min')) return (value || 1) * 60;
    if (target.includes('s')) return value || DEFAULT_SET_SECONDS;
    return (value || DEFAULT_REPS) * secondsPerRep(step);
}

/** Jeden element listy to jedna wykonana seria (na jedną stronę). */
function sumLoad(steps) {
    return steps.reduce((sum, step) => sum + (setSeconds(step) / 60) * getExerciseEffort(step), 0);
}

export function calculateSessionLoad(session) {
    return sumLoad((session?.sessionLog || []).filter((entry) => entry.status === 'completed' && !entry.isRest));
}

export function calculatePlanLoad(dayPlan) {
    return dayPlan ? sumLoad(generateFlatExercises(dayPlan).filter((step) => step.isWork)) : 0;
}

/** Ćwiczenia, które wnoszą do obciążenia najwięcej. */
export function getTopLoadExercises(dayPlan, count = 2) {
    const exercises = [...(dayPlan?.warmup || []), ...(dayPlan?.main || []), ...(dayPlan?.cooldown || [])];
    return exercises
        .map((ex) => ({ name: ex.name, load: calculatePlanLoad({ main: [ex] }) }))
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
