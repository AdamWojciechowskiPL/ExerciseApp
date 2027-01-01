// ExerciseApp/workoutMixer.js
import { state } from './state.js';
import { checkExerciseAvailability } from './clinicalEngine.js';
import { getUserClinicalContext } from './clinicalContext.js';

export const workoutMixer = {

    // Jedyny filtr ręcznej wymiany: ta sama kategoria i tylko ćwiczenia dozwolone klinicznie.
    listAlternatives: (categoryId, currentId) => {
        const clinicalCtx = getUserClinicalContext();
        return Object.entries(state.exerciseLibrary)
            .map(([id, data]) => ({ id, ...data }))
            .filter((ex) => ex.categoryId === categoryId && String(ex.id) !== String(currentId)
                && checkExerciseAvailability(ex, clinicalCtx).allowed);
    },

    getExerciseTempo: (exerciseId) => {
        const ex = state.exerciseLibrary[exerciseId];
        return ex ? (ex.defaultTempo || "Kontrolowane") : "Kontrolowane";
    }
};
