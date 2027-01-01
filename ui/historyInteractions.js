import { state } from '../state.js';
import dataStore from '../dataStore.js';
import { getChoice, setChoice } from './exerciseReport.js';

const SCORE_BY_FREQUENCY = { like: 15, dislike: -30 };
const LOG_BY_DIFFICULTY = {
    easy: { rir: 4, deviation: 'easy', rating: 'good' },
    ok: { rir: 2, deviation: null, rating: 'ok' },
    hard: { rir: 0, deviation: 'hard', rating: 'hard' }
};

/** Pokazuje wybór od razu, a po nieudanym zapisie przywraca poprzedni. */
async function saveChoice(cards, kind, value, save) {
    const previous = getChoice(cards[0], kind);
    const buttons = cards.flatMap((card) => [...card.querySelectorAll('.rating-choice')]);
    cards.forEach((card) => setChoice(card, kind, value));
    buttons.forEach((button) => { button.disabled = true; });
    try {
        await save();
    } catch (error) {
        console.error('Saving the rating failed:', error);
        cards.forEach((card) => setChoice(card, kind, previous));
        alert('Nie udało się zapisać oceny. Sprawdź połączenie i spróbuj ponownie.');
    } finally {
        buttons.forEach((button) => { button.disabled = false; });
    }
}

async function saveDifficulty(card, value) {
    if (value === getChoice(card, 'difficulty')) return;
    const { rir, deviation, rating } = LOG_BY_DIFFICULTY[value];
    await saveChoice([card], 'difficulty', value, async () => {
        const response = await dataStore.updateExerciseLog(card.dataset.sessionId, card.dataset.id, undefined, rir, deviation, rating);
        if (!response) throw new Error('Brak odpowiedzi');
    });
}

async function saveFrequency(cards, exerciseId, value) {
    const previous = getChoice(cards[0], 'frequency');
    const next = previous === value ? null : value;

    if (next === 'never') {
        const name = state.exerciseLibrary[exerciseId]?.name || 'to ćwiczenie';
        if (!confirm(`Usunąć „${name}” z planu na stałe? Przywrócisz je w Atlasie.`)) return;
        await saveChoice(cards, 'frequency', next, () => dataStore.addToBlacklist(exerciseId));
        return;
    }
    await saveChoice(cards, 'frequency', next, async () => {
        if (previous === 'never') await dataStore.removeFromBlacklist(exerciseId);
        const change = (SCORE_BY_FREQUENCY[next] || 0) - (SCORE_BY_FREQUENCY[previous] || 0);
        if (change === 0) return;
        const oldScore = state.userPreferences[exerciseId]?.score || 0;
        const response = await dataStore.updatePreference(exerciseId, 'set', Math.max(-100, Math.min(100, oldScore + change)));
        if (response) return;
        state.userPreferences[exerciseId].score = oldScore;
        throw new Error('Brak odpowiedzi');
    });
}

/** Oceny na karcie zapisanego treningu. Zwraca true, gdy kliknięcie dotyczyło oceny. */
export async function handleHistoryInteractions(event, { root }) {
    const button = event.target.closest('.rating-choice');
    if (!button) return false;

    const card = button.closest('.rating-card');
    const { kind, value } = button.dataset;
    if (kind === 'difficulty') {
        await saveDifficulty(card, value);
    } else {
        const cards = [...root.querySelectorAll('.rating-card')].filter((item) => item.dataset.id === card.dataset.id);
        await saveFrequency(cards, card.dataset.id, value);
    }
    return true;
}
