// ExerciseApp/workoutMixer.js
import { state } from './state.js';
import { checkExerciseAvailability } from './clinicalEngine.js';
import { getUserClinicalContext } from './clinicalContext.js';

// workoutMixer.js v3.3 (Cleaned up Devolution Logic)

// Alternatywy do ręcznej wymiany: ta sama kategoria, bez bieżącego ćwiczenia, tylko dozwolone dla użytkownika.
export function getSwapAlternatives(currentId, categoryId) {
    const clinicalCtx = getUserClinicalContext();
    return Object.entries(state.exerciseLibrary)
        .map(([id, data]) => ({ id, ...data }))
        .filter(ex => ex.categoryId === categoryId
            && String(ex.id) !== String(currentId)
            && checkExerciseAvailability(ex, clinicalCtx).allowed);
}

export const workoutMixer = {

    adaptVolume: (oldEx, newDef) => adaptVolumeInternal(oldEx, newDef),

    getExerciseTempo: (exerciseId) => {
        const ex = state.exerciseLibrary[exerciseId];
        return ex ? (ex.defaultTempo || "Kontrolowane") : "Kontrolowane";
    }
};

// --- HELPERY WEWNĘTRZNE ---

function adaptVolumeInternal(originalEx, newEx) {
    const SECONDS_PER_REP = state.settings.secondsPerRep || 6;

    if (['breathing', 'muscle_relaxation'].includes(newEx.categoryId)) {
        let minDuration = 60;
        if (newEx.maxDuration) minDuration = Math.max(60, Math.min(newEx.maxDuration, 120));
        return `${minDuration} s`;
    }
    const oldVal = (originalEx.reps_or_time || "").toString();
    const isOldTimeBased = /s\b|min\b|:/.test(oldVal);
    const newMaxDuration = newEx.maxDuration || 0;
    const newMaxReps = newEx.maxReps || 0;
    let newVal = oldVal;
    if (isOldTimeBased && newMaxReps > 0 && newMaxDuration === 0) {
        const seconds = parseSeconds(oldVal);
        let reps = Math.round(seconds / SECONDS_PER_REP);
        reps = Math.min(reps, newMaxReps);
        reps = Math.max(5, reps);
        newVal = `${reps}`;
    } else if (!isOldTimeBased && newMaxDuration > 0 && newMaxReps === 0) {
        const reps = parseReps(oldVal);
        let seconds = reps * SECONDS_PER_REP;
        seconds = Math.min(seconds, newMaxDuration);
        seconds = Math.max(15, seconds);
        newVal = `${seconds} s`;
    } else {
        if (isOldTimeBased && newMaxDuration > 0) {
            const seconds = parseSeconds(oldVal);
            if (seconds > newMaxDuration) newVal = `${newMaxDuration} s`;
        } else if (!isOldTimeBased && newMaxReps > 0) {
            const reps = parseReps(oldVal);
            if (reps > newMaxReps) newVal = `${newMaxReps}`;
        }
    }
    return newVal;
}

function parseSeconds(val) { const v = val.toLowerCase(); return v.includes('min') ? parseFloat(v) * 60 : (parseInt(v) || 45); }
function parseReps(val) { return parseInt(val) || 10; }