import { state } from './state.js';
import { callAPI } from './apiClient.js';
import { applyServerUpdate } from './doseLimits.js';

const SCORE_LIKE = 15;
const SCORE_DISLIKE = -30;
const SCORE_MAX = 100;
const SCORE_MIN = -100;

export const preferencesStore = {
    async fetchUserPreferences() {
        try {
            const preferences = await callAPI('get-user-preferences');
            state.userPreferences = preferences || {};
            return state.userPreferences;
        } catch (error) {
            return {};
        }
    },

    async updatePreference(exerciseId, action, value = null) {
        if (!state.userPreferences[exerciseId]) state.userPreferences[exerciseId] = { score: 0, difficulty: 0 };

        if (action === 'set') {
            state.userPreferences[exerciseId].score = value;
        } else {
            let current = state.userPreferences[exerciseId].score || 0;
            if (action === 'like') current += SCORE_LIKE;
            if (action === 'dislike') current += SCORE_DISLIKE;
            state.userPreferences[exerciseId].score = Math.max(SCORE_MIN, Math.min(SCORE_MAX, current));
        }

        state.userPreferences[exerciseId].updatedAt = new Date().toISOString();

        try {
            const response = await callAPI('update-preference', { method: 'POST', body: { exerciseId, action, value } });
            if (response) {
                if (response.newScore !== undefined) state.userPreferences[exerciseId].score = response.newScore;
            }
            return response;
        } catch (error) {
            console.error('Update pref failed:', error);
        }
    },

    /** Zmiana limitów z katalogu: set_ceiling { unit, set, total }, clear_ceiling { unit }, clear_floor { unit }, clear. */
    async changeExerciseLimits(exerciseId, action, values = {}) {
        applyServerUpdate(await callAPI('exercise-limits', { method: 'POST', body: { exerciseId, action, ...values } }));
        if (action === 'clear' && state.userPreferences[exerciseId]) state.userPreferences[exerciseId].difficulty = 0;
    },

    async restoreVariant(exerciseId) {
        await callAPI('exercise-limits', { method: 'POST', body: { exerciseId, action: 'restore_variant' } });
        delete state.overrides[exerciseId];
    },

    /** Odpowiedź na pytanie po treningu: type 'raise' | 'devolution' | 'evolution'. */
    async answerProposal({ exerciseId, type, sessionId, unit }, accept) {
        const response = await callAPI('adaptation-decision', { method: 'POST', body: { exerciseId, type, sessionId, unit, accept } });
        applyServerUpdate(response);
        if (response?.override) state.overrides[response.override.originalId] = response.override.replacementId;
    }
};
