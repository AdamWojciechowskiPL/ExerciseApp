// netlify/functions/patch-session-feedback.js
'use strict';

const { pool, getUserIdFromEvent } = require('./_auth-helper.js');
const { validatePainMonitoring, NEXT_DAY_RESPONSES, NEXT_DAY_FLAGS } = require('./_data-contract.js');
const { evaluateSessionPain } = require('./_pain-monitoring.js');
const { updateRomProgress } = require('./_phase-manager.js');
const { buildSafetyBlock, mergeSafetyBlocks } = require('../../shared/clinical-core/triage.js');

const jsonResponse = (statusCode, body) => ({ statusCode, body: JSON.stringify(body) });

// Różnicę względem bólu sprzed treningu liczy serwer. Przy „lepiej” i „tak samo” nie pytamy o liczbę,
// ale zgłoszone objawy zapisujemy zawsze.
function buildNextDayAnswer(answer, baseline) {
    const isWorse = answer.response === 'worse';
    const maxNprs = isWorse ? answer.max_nprs : baseline;
    const flags = Object.fromEntries(NEXT_DAY_FLAGS.map((field) => [field, answer[field] === true]));
    return { response: answer.response, max_nprs: maxNprs, delta_vs_baseline: maxNprs - baseline, ...flags, updated_at: new Date().toISOString() };
}

async function applyAnswerToSettings(client, userId, status, hasNeuroSymptoms) {
    const res = await client.query('SELECT settings FROM user_settings WHERE user_id = $1 FOR UPDATE', [userId]);
    const settings = res.rows[0]?.settings;
    if (!settings) return null;

    updateRomProgress(settings.phase_manager?.rom_profile, status);
    if (hasNeuroSymptoms) {
        settings.safety_block = mergeSafetyBlocks(settings.safety_block, buildSafetyBlock(['progressive_neuro_deficit']));
    }
    await client.query('UPDATE user_settings SET settings = $1 WHERE user_id = $2', [JSON.stringify(settings), userId]);
    return settings.safety_block || null;
}

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST' && event.httpMethod !== 'PATCH') return { statusCode: 405, body: 'Method Not Allowed' };

    let userId;
    try { userId = await getUserIdFromEvent(event); } catch (_) { return jsonResponse(401, { error: 'Unauthorized' }); }

    let answer;
    try { answer = JSON.parse(event.body); } catch (_) { return jsonResponse(400, { error: 'Invalid JSON' }); }
    if (!answer?.sessionId || !NEXT_DAY_RESPONSES.includes(answer.response)) {
        return jsonResponse(400, { error: 'Missing sessionId or response' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const reject = async (statusCode, error) => {
            await client.query('ROLLBACK');
            return jsonResponse(statusCode, { error });
        };

        const res = await client.query(
            'SELECT session_data FROM training_sessions WHERE session_id = $1 AND user_id = $2 FOR UPDATE',
            [answer.sessionId, userId]
        );
        if (res.rowCount === 0) return await reject(404, 'Session not found');

        const sessionData = res.rows[0].session_data;
        if (sessionData.feedback?.type !== 'pain_monitoring') return await reject(400, 'Session has no pain answer');
        if (sessionData.feedback.after24h) return await reject(409, 'Already answered');

        const feedback = {
            ...sessionData.feedback,
            // Bez bólu sprzed treningu punktem odniesienia jest ból zgłoszony zaraz po nim.
            after24h: buildNextDayAnswer(answer, sessionData.feedback.baseline_nprs ?? sessionData.feedback.during?.max_nprs ?? 0)
        };
        const validation = validatePainMonitoring(feedback, { requireAfter24h: true });
        if (!validation.valid) return await reject(400, `Validation failed: ${validation.error}`);

        await client.query(
            'UPDATE training_sessions SET session_data = $1 WHERE session_id = $2 AND user_id = $3',
            [JSON.stringify({ ...sessionData, feedback }), answer.sessionId, userId]
        );
        const { status } = evaluateSessionPain(feedback);
        const safetyBlock = await applyAnswerToSettings(client, userId, status, feedback.after24h.neuro_red_flags);
        await client.query('COMMIT');

        return jsonResponse(200, { painStatus: status, safety_block: safetyBlock });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Patch Feedback Error:', error.message);
        return jsonResponse(500, { error: 'Server error' });
    } finally {
        client.release();
    }
};
