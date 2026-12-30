'use strict';

const { updatePhaseStateAfterSession, checkDetraining } = require('../_phase-manager.js');
const { enrichSessionLog, applyPreferenceAndPlanAdaptation } = require('./adaptation-service.js');
const { calculateUserStats } = require('./stats-service.js');
const { analyzePainResponse, isExplicitlyHard, PAIN_CONFIG } = require('../_pain-monitoring.js');

const PREVIOUS_SESSIONS_LIMIT = 10;
const PHASE_REVIEW_SESSIONS = 3;

// Bieżąca sesja nie ma jeszcze odpowiedzi z następnego dnia, więc o progresji decydują poprzednie.
async function loadProgressContext(client, userId, sessionData, painAnswersAt) {
    const res = await client.query(`
        SELECT completed_at, session_data->'feedback' as feedback, session_data->'sessionLog' as logs
        FROM training_sessions WHERE user_id = $1 ORDER BY completed_at DESC LIMIT ${PREVIOUS_SESSIONS_LIMIT}
    `, [userId]);
    const previousSessions = res?.rows || [];
    const pain = analyzePainResponse(previousSessions, { painAnswersAt });
    const isPainfulToday = Number(sessionData.feedback?.during?.max_nprs) > PAIN_CONFIG.maxPainDuring.green;
    const reviewedLogs = [
        ...(sessionData.sessionLog || []),
        ...previousSessions.slice(0, PHASE_REVIEW_SESSIONS).flatMap((session) => session.logs || [])
    ];

    return {
        painStatus: isPainfulToday ? 'amber' : pain.painStatus,
        greenStreak: isPainfulToday ? 0 : pain.greenStreak,
        hasRecentHard: reviewedLogs.some(isExplicitlyHard),
        previousSessions
    };
}

async function executeSaveSessionTransaction(client, userId, payload) {
    const { planId, startedAt, completedAt, exerciseRatings, exerciseDifficultyRatings } = payload;
    let { session_data } = payload;

    await client.query('BEGIN');

    try {
        const settingsRes = await client.query('SELECT settings FROM user_settings WHERE user_id = $1 FOR UPDATE', [userId]);
        const settings = settingsRes.rows[0]?.settings || {};

        const progressContext = await loadProgressContext(client, userId, session_data, settings.pain_answers_at);
        let phaseTransition = null;
        let phaseState = settings.phase_manager;

        if (phaseState) {
            phaseState = checkDetraining(phaseState);
            const activePhaseId = phaseState.override.mode || phaseState.current_phase_stats.phase_id;
            const updateResult = updatePhaseStateAfterSession(phaseState, activePhaseId, settings.wizardData, progressContext);
            phaseState = updateResult.newState;
            phaseTransition = updateResult.transition;
            settings.phase_manager = phaseState;
        }

        session_data = enrichSessionLog(session_data, settings);

        // Stan wysyłki do Garmin ustawia wyłącznie garmin-upload.
        delete session_data.garmin;

        const inserted = await client.query(`
            INSERT INTO training_sessions (user_id, plan_id, started_at, completed_at, session_data)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING session_id
        `, [userId, planId, startedAt, completedAt, JSON.stringify({
            ...session_data,
            exerciseRatings,
            exerciseDifficultyRatings
        })]);

        const adaptationResult = await applyPreferenceAndPlanAdaptation(
            client,
            userId,
            session_data.sessionLog,
            settings,
            exerciseRatings,
            exerciseDifficultyRatings,
            progressContext
        );

        const newStats = await calculateUserStats(client, userId);

        await client.query(
            'UPDATE user_settings SET settings = $1 WHERE user_id = $2',
            [JSON.stringify(settings), userId]
        );

        await client.query('COMMIT');

        return {
            sessionId: inserted?.rows?.[0]?.session_id ?? null,
            adaptationResult,
            newStats,
            phaseState,
            phaseTransition,
            session_data
        };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    }
}

module.exports = { executeSaveSessionTransaction };
