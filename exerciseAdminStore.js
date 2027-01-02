// ExerciseApp/exerciseAdminStore.js
// Zmiany w bazie ćwiczeń. Uprawnienia sprawdza serwer; przyciski widzi tylko właściciel.
import { state } from './state.js';
import { callAPI } from './apiClient.js';
import { applyServerUpdate } from './doseLimits.js';
import { settingsStore } from './settingsStore.js';

async function applyChange(response) {
    applyServerUpdate(response);
    state.animationCache.delete(response.id);
    await settingsStore.loadAppContent();
}

export const exerciseAdminStore = {
    async fetchExerciseForEdit(id) {
        return callAPI('manage-exercise', { params: { id } });
    },

    /** Bez id tworzy nowe ćwiczenie. */
    async saveExercise({ id, version, exercise, acceptWarnings }) {
        const response = await callAPI('manage-exercise', { method: id ? 'PUT' : 'POST', body: { id, version, exercise, acceptWarnings } });
        await applyChange(response);
        return response;
    },

    async deleteExercise({ id, name, version }) {
        const response = await callAPI('manage-exercise', { method: 'DELETE', body: { id, name, version } });
        state.blacklist = state.blacklist.filter((blockedId) => blockedId !== id);
        state.overrides = Object.fromEntries(Object.entries(state.overrides || {}).filter((pair) => !pair.includes(id)));
        delete state.userPreferences[id];
        delete state.exercisePace?.[id];
        await applyChange(response);
    }
};
