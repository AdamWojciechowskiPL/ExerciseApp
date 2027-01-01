// netlify/functions/update-exercise-log.js
'use strict';

const { runWithSettings, loadLastDoneAt, respond } = require('./_settings-transaction.js');
const { loadAllLimits } = require('./_dose-limits.js');
const { applyLimitsToPlan } = require('./_plan-patch.js');
const { rebuildSessionEvents } = require('./save-session/limits-service.js');
const { PAIN_CONFIG } = require('./_pain-monitoring.js');

function resolveRating({ rating, difficultyDeviation, rir }, current) {
    if (rating !== undefined) return rating;
    if (difficultyDeviation === 'easy') return 'good';
    if (difficultyDeviation === 'hard') return 'hard';
    if (rir === undefined) return current;
    if (rir === 0) return 'hard';
    return rir >= 3 ? 'good' : 'ok';
}

// Ocena dotyczy całego ćwiczenia, więc trafia do wszystkich jego serii.
function applyAssessment(log, exerciseId, changes) {
    const entries = log.filter((entry) => String(entry.exerciseId || entry.id) === String(exerciseId));
    for (const entry of entries) {
        for (const field of ['tech', 'rir', 'difficultyDeviation']) {
            if (changes[field] !== undefined) entry[field] = changes[field];
        }
        entry.rating = resolveRating(changes, entry.rating);
        entry.inferred = false;
        delete entry.inferenceReason;
    }
    return entries.length > 0;
}

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };

    try {
        const { sessionId, exerciseId, tech, rir, difficultyDeviation, rating } = JSON.parse(event.body);
        const hasAssessment = [tech, rir, difficultyDeviation, rating].some((value) => value !== undefined);
        if (!sessionId || !exerciseId || !hasAssessment) return respond(400, { error: 'Missing required fields' });

        return await runWithSettings(event, async ({ client, userId, settings }) => {
            const res = await client.query(
                `SELECT session_data, completed_at FROM training_sessions WHERE session_id = $1 AND user_id = $2 FOR UPDATE`,
                [sessionId, userId]
            );
            if (res.rowCount === 0) return { status: 404, body: { error: 'Session not found' } };

            const { session_data: sessionData, completed_at: completedAt } = res.rows[0];
            const log = sessionData.sessionLog || [];
            if (!applyAssessment(log, exerciseId, { tech, rir, difficultyDeviation, rating })) {
                return { status: 404, body: { error: 'Exercise not found in session log' } };
            }
            await client.query('UPDATE training_sessions SET session_data = $1 WHERE session_id = $2', [JSON.stringify(sessionData), sessionId]);

            const limits = await rebuildSessionEvents(client, userId, {
                sessionId, completedAt, sessionLog: log, exerciseId, phaseId: sessionData.phaseId || null,
                isPainfulToday: Number(sessionData.feedback?.during?.max_nprs) > PAIN_CONFIG.maxPainDuring.green
            });
            const isPlanChanged = applyLimitsToPlan(settings.dynamicPlanData, exerciseId, limits, await loadLastDoneAt(client, userId, exerciseId));
            return {
                body: { message: 'Log updated successfully', updatedLog: log, limits: await loadAllLimits(client, userId) },
                isPlanChanged
            };
        });
    } catch (error) {
        console.error('Update Log Error:', error);
        return respond(500, { error: error.message });
    }
};
