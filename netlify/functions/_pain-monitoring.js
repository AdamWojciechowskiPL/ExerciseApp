// netlify/functions/_pain-monitoring.js
'use strict';

const PAIN_CONFIG = {
    maxPainDuring: { green: 5, amber: 7 },
    maxDeltaFromBaseline: { green: 1, amber: 3 },
    modifiers: { green: 1.0, unknown: 1.0, amber: 0.9, red: 0.75 }
};

// Tyle ostatnich sesji bierzemy pod uwagę przy ocenie bólu.
const PAIN_HISTORY_SESSIONS = 10;

// Tylko w treningach sprzed wersji 5.2.0 (dawny przycisk „Przerywam z powodu bólu”). Liczy się jak „za trudne”.
const HARD_LOG_STATUS = 'stopped_pain';

const isDirectionalWorsening = (after24h) => Boolean(after24h) && (
    Number(after24h.delta_vs_baseline) >= 2 || after24h.directional_worse === true
);

/**
 * Status jednej sesji. Wystarcza ból zgłoszony po treningu; odpowiedź z następnego dnia (starsze sesje) może go
 * tylko pogorszyć. Bez oceny bólu status to "unknown", czyli ani zmniejszenia obciążenia, ani progresji.
 */
function evaluateSessionPain(feedback) {
    if (!feedback || feedback.type !== 'pain_monitoring') return { status: 'unknown', reason: 'no_answer', duringMax: 0, delta: 0 };

    const after = feedback.after24h || null;
    const duringMax = Number(feedback.during?.max_nprs) || 0;
    const delta = Number(after?.delta_vs_baseline) || 0;
    const result = (status, reason) => ({ status, reason, duringMax, delta });

    if (after?.neuro_red_flags === true) return result('red', 'neuro_flags_detected');
    if (duringMax > PAIN_CONFIG.maxPainDuring.amber || delta > PAIN_CONFIG.maxDeltaFromBaseline.amber) return result('red', 'high_pain_metrics');

    const hasMorningSymptoms = ['night_pain', 'stiffness_increased', 'swelling', 'directional_worse'].some((field) => after?.[field] === true);
    if (duringMax > PAIN_CONFIG.maxPainDuring.green || delta > PAIN_CONFIG.maxDeltaFromBaseline.green
        || hasMorningSymptoms || after?.response === 'worse') {
        return result('amber', 'moderate_symptoms');
    }
    const isRated = Boolean(after) || Number.isFinite(feedback.during?.max_nprs);
    return isRated ? result('green', 'ok') : result('unknown', 'no_pain_rating');
}

// Odpowiedzi opisujące bieżący ból. wizard_completed_at odróżnia nową ankietę z tymi samymi odpowiedziami od odświeżenia planu.
const PAIN_ANSWER_FIELDS = [
    'pain_locations', 'pain_intensity', 'daily_impact', 'pain_character', 'trigger_movements', 'relief_movements',
    'symptom_onset', 'symptom_duration', 'symptom_trend', 'wizard_completed_at'
];

const painAnswersKey = (data) => JSON.stringify(PAIN_ANSWER_FIELDS.map((field) => {
    const value = data?.[field];
    return Array.isArray(value) ? value.map(String).sort() : String(value ?? '');
}));

// Data odpowiedzi o bólu według serwera. Starsze dobre sesje nie dotyczą nowo zgłoszonych dolegliwości.
function resolvePainAnswersAt(settings, userData, now = new Date()) {
    return painAnswersKey(settings?.wizardData) === painAnswersKey(userData)
        ? settings.pain_answers_at || null
        : now.toISOString();
}

/**
 * @param {Array<{feedback?: object, completed_at?: string|Date}>} recentSessions od najnowszej
 * @param {{ painAnswersAt?: string|null }} options seria zielonych sesji liczy się od tej daty
 */
function analyzePainResponse(recentSessions, { painAnswersAt = null } = {}) {
    const sessions = Array.isArray(recentSessions) ? recentSessions : [];
    const isCurrent = (session) => !painAnswersAt || new Date(session?.completed_at) > new Date(painAnswersAt);
    const evaluated = sessions.map((session) => ({ ...evaluateSessionPain(session?.feedback), isCurrent: isCurrent(session) }));
    // Sesja bez odpowiedzi niczego nie potwierdza: ostrzeżenie trwa do pierwszej zielonej odpowiedzi.
    const newest = evaluated[0] || evaluateSessionPain(null);
    const lastKnown = evaluated.find((session) => session.status !== 'unknown');
    const latest = lastKnown && lastKnown.status !== 'green' ? lastKnown : newest;

    const answered = sessions.filter((session) => session?.feedback?.after24h);
    const firstNotWorse = answered.findIndex((session) => !isDirectionalWorsening(session.feedback.after24h));
    const known = evaluated.filter((session) => session.status !== 'unknown');
    const firstNotGreen = known.findIndex((session) => session.status !== 'green' || !session.isCurrent);

    return {
        painStatus: latest.status,
        painDuringMax: latest.duringMax,
        pain24hDelta: latest.delta,
        directionalNegative24hCount: firstNotWorse === -1 ? answered.length : firstNotWorse,
        greenStreak: firstNotGreen === -1 ? known.length : firstNotGreen,
        painModifier: PAIN_CONFIG.modifiers[latest.status],
        painReason: latest.reason
    };
}

// Znacznik „Bolało” przy ćwiczeniu (podsumowanie treningu i historia).
const isPainful = (log) => log?.painful === true;
const isExplicitlyHard = (log) => isPainful(log) || log?.status === HARD_LOG_STATUS
    || (log?.inferred !== true && (log?.rating === 'hard' || log?.difficultyDeviation === 'hard'));
const isExplicitlyEasy = (log) => !isPainful(log) && log?.status === 'completed' && log?.difficultyDeviation === 'easy';

module.exports = { PAIN_CONFIG, PAIN_HISTORY_SESSIONS, HARD_LOG_STATUS, evaluateSessionPain, analyzePainResponse, resolvePainAnswersAt, isPainful, isExplicitlyHard, isExplicitlyEasy };
