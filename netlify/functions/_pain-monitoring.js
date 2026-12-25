// netlify/functions/_pain-monitoring.js
'use strict';

const PAIN_CONFIG = {
    maxPainDuring: { green: 5, amber: 7 },
    maxDeltaFromBaseline: { green: 1, amber: 3 },
    modifiers: { green: 1.0, unknown: 1.0, amber: 0.9, red: 0.75 }
};

const HARD_LOG_STATUS = 'stopped_pain';

const isDirectionalWorsening = (after24h) => Boolean(after24h) && (
    Number(after24h.delta_vs_baseline) >= 2 || after24h.directional_worse === true
);

/**
 * Status jednej sesji. Zielony wymaga odpowiedzi z następnego dnia; jej brak daje "unknown",
 * czyli ani zmniejszenia obciążenia, ani progresji.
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
    return after ? result('green', 'ok') : result('unknown', 'no_next_day_answer');
}

/** @param {Array<{feedback?: object}>} recentSessions od najnowszej */
function analyzePainResponse(recentSessions) {
    const sessions = Array.isArray(recentSessions) ? recentSessions : [];
    const evaluated = sessions.map((session) => evaluateSessionPain(session?.feedback));
    const latest = evaluated[0] || evaluateSessionPain(null);

    const firstNotWorse = sessions.findIndex((session) => !isDirectionalWorsening(session?.feedback?.after24h));
    const firstNotGreen = evaluated.findIndex((session) => session.status !== 'green');

    return {
        painStatus: latest.status,
        painDuringMax: latest.duringMax,
        pain24hDelta: latest.delta,
        directionalNegative24hCount: firstNotWorse === -1 ? sessions.length : firstNotWorse,
        greenStreak: firstNotGreen === -1 ? evaluated.length : firstNotGreen,
        painModifier: PAIN_CONFIG.modifiers[latest.status],
        painReason: latest.reason
    };
}

const isExplicitlyHard = (log) => log?.status === HARD_LOG_STATUS
    || (log?.inferred !== true && (log?.rating === 'hard' || log?.difficultyDeviation === 'hard'));
const isExplicitlyEasy = (log) => log?.status === 'completed' && log?.difficultyDeviation === 'easy';

module.exports = { PAIN_CONFIG, HARD_LOG_STATUS, evaluateSessionPain, analyzePainResponse, isExplicitlyHard, isExplicitlyEasy };
