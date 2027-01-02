// netlify/functions/_amps-engine.js
'use strict';

const { keepExistingExercises } = require('./_stats-helper.js');

const SCORE_LIKE_INCREMENT = 15;
const SCORE_DISLIKE_DECREMENT = 30;
const SCORE_MAX = 100;
const SCORE_MIN = -100;

/**
 * Helper: Oblicza oczekiwany czas trwania serii (Time Under Tension)
 * Służy do porównania z czasem rzeczywistym (entry.duration).
 */
function calculateExpectedDuration(repsOrTime, secondsPerRep = 6) {
    const val = String(repsOrTime || '').toLowerCase();

    // Jeśli zadano czas (np. "45 s")
    if (val.includes('s') || val.includes('min')) {
        if (val.includes('min')) {
            const match = val.match(/(\d+(?:[.,]\d+)?)/);
            return match ? parseFloat(match[0].replace(',', '.')) * 60 : 60;
        }
        return parseInt(val) || 30;
    }

    // Jeśli zadano powtórzenia (np. "10")
    const reps = parseInt(val) || 10;
    // Unilateral (na stronę) zajmuje 2x więcej czasu + margines na zmianę
    // Bilateral: 1.0, Unilateral: ~2.2 (czas na stronę L + P + przejście)
    const isUnilateral = val.includes('/str') || val.includes('stron');
    const multiplier = isUnilateral ? 2.2 : 1.0;

    return reps * secondsPerRep * multiplier;
}

/**
 * AMPS: SMART INFERENCE ENGINE v2.0
 * Uzupełnia brakujące dane w logu sesji na podstawie kontekstu (czas, trudność).
 */
function inferMissingSessionData(sessionLog, userSettings = {}) {
    if (!Array.isArray(sessionLog)) return sessionLog;

    // Pobieramy globalne tempo usera (domyślnie 6s na powtórzenie)
    const pace = userSettings.secondsPerRep || 6;

    return sessionLog.map(entry => {
        if (entry.status !== 'completed' || entry.isRest) return entry;

        // Jeśli dane zostały już wpisane ręcznie przez modal "Detail Assessment" (i nie jest to szybka ocena), zostawiamy je
        if (entry.rating && !entry.inferred && entry.difficultyDeviation === undefined) {
            return entry;
        }

        const newEntry = { ...entry };

        // 1. Analiza Pacingu (Czas rzeczywisty vs Oczekiwany)
        // entry.duration pochodzi ze stopera w training.js (czas netto wykonywania)
        const expectedDuration = calculateExpectedDuration(entry.reps_or_time, pace);
        const actualDuration = entry.duration || expectedDuration; // Fallback jeśli błąd stopera

        // Ratio: > 1.0 (Wolniej/Dłużej), < 1.0 (Szybciej/Krócej)
        // Np. 1.3 oznacza, że robiliśmy ćwiczenie 30% dłużej niż planowano (Grind)
        const paceRatio = expectedDuration > 0 ? (actualDuration / expectedDuration) : 1.0;

        // Czy ćwiczenie jest złożone technicznie? (Lvl 4+)
        const isComplex = (parseInt(entry.difficultyLevel || 1, 10)) >= 4;

        // --- LOGIKA OCENY (User Intent + Pacing Data) ---

        // PRZYPADEK 1: User kliknął "TRUDNE" (lub difficultyDeviation='hard')
        if (newEntry.difficultyDeviation === 'hard' || newEntry.rating === 'hard') {
            newEntry.rating = 'hard';

            if (paceRatio < 0.75) {
                // Zrobił dużo szybciej niż planowano -> "Rwanie" techniki, kompensacja pędem
                newEntry.tech = 5; // Technika ucierpiała
                newEntry.rir = 1;  // Siła jeszcze była, ale technika padła
                newEntry.inferenceReason = "Rushed Hard Set (Momentum)";
            } else if (paceRatio > 1.25) {
                // Zrobił dużo wolniej -> "Grind" (walka z ciężarem, velocity loss)
                newEntry.tech = 8; // Technika utrzymana (w miarę)
                newEntry.rir = 0;  // Prawdziwy upadek mięśniowy
                newEntry.inferenceReason = "Grinded Failure";
            } else {
                // Standardowe trudne
                newEntry.tech = isComplex ? 6 : 9; // Przy trudnych ćwiczeniach zakładamy gorszą technikę przy failure
                newEntry.rir = 0;
            }
        }

        // PRZYPADEK 2: User kliknął "ŁATWE" (lub difficultyDeviation='easy')
        else if (newEntry.difficultyDeviation === 'easy') {
            newEntry.rating = 'good';

            if (paceRatio > 1.1) {
                // Robił bardzo wolno/dokładnie -> To nie było AŻ TAK łatwe, po prostu kontrolowane
                newEntry.tech = 10;
                newEntry.rir = 3;
                newEntry.inferenceReason = "Slow Controlled Easy";
            } else {
                // Standardowe łatwe (lub szybkie)
                newEntry.tech = 10;
                newEntry.rir = 4; // RPE 6 (duży zapas)
            }
        }

        // PRZYPADEK 3: Brak reakcji (Neutral) - Inteligentne domyślanie się
        // Jeśli nie ma ratingu i RIR jest pusty -> User nie kliknął nic
        else if (!newEntry.rating && (newEntry.rir === undefined || newEntry.rir === null)) {
            newEntry.rating = 'ok';
            newEntry.inferred = true;

            // Jeśli znacznie odbiegł od czasu, korygujemy RIR
            if (paceRatio > 1.3) {
                // Bardzo wolno -> Prawdopodobnie było ciężej niż 'ok'
                newEntry.rir = 1.5;
                newEntry.tech = 8;
                newEntry.inferenceReason = "Auto-detected Grind (Slow)";
            } else if (paceRatio < 0.7) {
                // Szybkie tempo nie jest dowodem, że było łatwo: może oznaczać pośpiech albo ból.
                newEntry.rir = 2;
                newEntry.tech = 9;
                newEntry.inferenceReason = "Auto-detected Speed (Fast)";
            } else {
                // Idealnie w punkt (Sweet Spot)
                newEntry.rir = 2;
                newEntry.tech = 9;
                newEntry.inferenceReason = "Perfect Pace";
            }
        }

        return newEntry;
    });
}

/**
 * AMPS: PREFERENCES ENGINE
 * Aktualizacja Affinity Score (Lubi/Nie lubi)
 */
function normalizeDifficultyRating(value) {
    const parsed = Number(value);
    if (parsed === -1 || parsed === 0 || parsed === 1) return parsed;
    return null;
}

async function updatePreferences(client, userId, ratings = [], difficultyRatings = []) {
    const hasAffinityRatings = Array.isArray(ratings) && ratings.length > 0;
    const hasDifficultyRatings = Array.isArray(difficultyRatings) && difficultyRatings.length > 0;
    if (!hasAffinityRatings && !hasDifficultyRatings) return;

    const scoreDeltas = new Map();
    const difficultyMap = new Map();

    (hasAffinityRatings ? ratings : []).forEach(r => {
        const exId = String(r.exerciseId);
        if (r.action === 'like') scoreDeltas.set(exId, SCORE_LIKE_INCREMENT);
        else if (r.action === 'dislike') scoreDeltas.set(exId, -SCORE_DISLIKE_DECREMENT);
    });

    (hasDifficultyRatings ? difficultyRatings : []).forEach(r => {
        const exId = String(r.exerciseId || '');
        const normalized = normalizeDifficultyRating(r.difficultyRating);
        if (!exId || normalized === null) return;
        difficultyMap.set(exId, normalized);
    });

    const existing = new Set(await keepExistingExercises(client, [...new Set([...scoreDeltas.keys(), ...difficultyMap.keys()])]));

    for (const [exerciseId, delta] of scoreDeltas.entries()) {
        if (!existing.has(exerciseId)) continue;
        const sql = `
            INSERT INTO user_exercise_preferences (user_id, exercise_id, affinity_score, updated_at)
            VALUES ($1, $2, $3::INTEGER, CURRENT_TIMESTAMP)
            ON CONFLICT (user_id, exercise_id) DO UPDATE SET
                affinity_score = LEAST(${SCORE_MAX}, GREATEST(${SCORE_MIN}, COALESCE(user_exercise_preferences.affinity_score, 0) + $3::INTEGER)),
                updated_at = CURRENT_TIMESTAMP
        `;
        await client.query(sql, [userId, exerciseId, delta]);
    }

    for (const [exerciseId, difficultyRating] of difficultyMap.entries()) {
        if (!existing.has(exerciseId)) continue;
        const sql = `
            INSERT INTO user_exercise_preferences (user_id, exercise_id, difficulty_rating, updated_at)
            VALUES ($1, $2, $3::INTEGER, CURRENT_TIMESTAMP)
            ON CONFLICT (user_id, exercise_id) DO UPDATE SET
                difficulty_rating = $3::INTEGER,
                updated_at = CURRENT_TIMESTAMP
        `;
        await client.query(sql, [userId, exerciseId, difficultyRating]);
    }
}

module.exports = {
    inferMissingSessionData,
    updatePreferences
};
