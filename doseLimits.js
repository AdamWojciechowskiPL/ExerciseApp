// ExerciseApp/doseLimits.js
// Limity dawki w telefonie: opis dla użytkownika i zastosowanie tam, gdzie plan nie przechodzi przez serwer.
import { state } from './state.js';
import { clearPlanFromStorage } from './utils.js';
import './shared/dose-limits-core.js';

const core = globalThis.__DoseLimitsCore;
const UNITS = ['sec', 'reps'];
const UNIT_LABELS = { sec: 's', reps: 'powt.' };

export const MINIMUM_DOSE = core.MINIMUM;
export const { parseDose } = core;
export const hasDoseLimits = (exerciseId) => core.hasLimits(state.exerciseLimits[exerciseId]);

/** Serwer po każdej zmianie ocen odsyła limity i, jeśli go poprawił, plan. Kopia planu w telefonie musi być ta sama. */
export function applyServerUpdate(response) {
    if (response?.limits) state.exerciseLimits = response.limits;
    if (!response?.plan) return;
    state.settings.dynamicPlanData = response.plan;
    clearPlanFromStorage();
}

export const describeDose = ({ set, total }, unit) => `seria ${set}\u00a0${UNIT_LABELS[unit]}, razem ${total}\u00a0${UNIT_LABELS[unit]}`;

/** [{ kind: 'ceiling' | 'floor', unit, set, total, phase }] */
export function listDoseLimits(exerciseId) {
    const limits = state.exerciseLimits[exerciseId];
    return UNITS.flatMap((unit) => ['ceiling', 'floor']
        .filter((kind) => limits?.[unit]?.[kind])
        .map((kind) => ({ kind, unit, ...limits[unit][kind] })));
}

/** Jednostka, w której użytkownik ustawia limit ćwiczenia. */
export function limitUnitOf(exerciseId) {
    const existing = listDoseLimits(exerciseId)[0];
    if (existing) return existing.unit;
    return Number(state.exerciseLibrary[exerciseId]?.maxDuration) > 0 ? 'sec' : 'reps';
}

/** Dawka zamiennika wybranego ręcznie, z jego sufitem. */
export function buildSwappedDose(oldEx, newEx) {
    const dose = core.replaceDose(oldEx, newEx, state.settings.secondsPerRep || undefined);
    const limited = core.applyLimits({ ...newEx, ...dose }, state.exerciseLimits[newEx.id]);
    return { sets: limited.sets, reps_or_time: limited.reps_or_time, limitedByCeiling: limited.isCapped };
}

/** Krok protokołu opisuje jedną stronę, więc sets to serie na stronę, a dawka nie ma dopisku „/str.”. */
export function buildSwappedStepDose(step, newEx) {
    const dose = core.parseDose(core.convertDose(step.reps_or_time, newEx, state.settings.secondsPerRep || undefined));
    return dose ? core.formatDose({ ...dose, perSide: false }) : step.reps_or_time;
}

/** Przycina krok protokołu do sufitu ćwiczenia. Zwraca { sets, value } albo null, gdy nie ma czego zmieniać. */
export function capProtocolStep(step) {
    const dose = core.parseDose(step.reps_or_time);
    const ceiling = dose && core.isLimitable(step) ? state.exerciseLimits[step.exerciseId || step.id]?.[dose.unit]?.ceiling : null;
    const sets = parseInt(step.sets, 10) || 1;
    if (!ceiling || core.fitsUnder(sets, dose.value, ceiling)) return null;
    const fitted = core.fitUnderCeiling(sets, dose.value, ceiling, dose.unit);
    return { sets: fitted.n, value: fitted.value };
}
