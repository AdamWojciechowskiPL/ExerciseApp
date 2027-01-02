// netlify/functions/_settings-transaction.js
'use strict';

const { pool, getUserIdFromEvent } = require('./_auth-helper.js');

const respond = (statusCode, body) => ({ statusCode, body: JSON.stringify(body) });

const loadLastDoneAt = async (client, userId, exerciseId) => {
    const res = await client.query(
        `SELECT MAX(completed_at) AS last_done_at FROM training_sessions WHERE user_id = $1 AND session_data->'sessionLog' @> $2::jsonb`,
        [userId, JSON.stringify([{ exerciseId, status: 'completed' }])]
    );
    return res?.rows?.[0]?.last_done_at || null;
};

/**
 * Wykonuje zmianę w transakcji z zablokowanymi ustawieniami użytkownika.
 * work({ client, userId, settings }) zwraca { status?, body, isPlanChanged }; status od 400 wycofuje transakcję.
 * Zmieniony plan trafia do odpowiedzi, żeby telefon podmienił swoją kopię.
 * knownUser.userId: użytkownik sprawdzony już przez wywołującego.
 */
async function runWithSettings(event, work, knownUser = {}) {
    const userId = knownUser.userId || await getUserIdFromEvent(event);
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const res = await client.query('SELECT settings FROM user_settings WHERE user_id = $1 FOR UPDATE', [userId]);
        const settings = res.rows[0]?.settings || {};
        const { status = 200, body, isPlanChanged = false } = await work({ client, userId, settings });
        if (status >= 400) {
            await client.query('ROLLBACK');
            return respond(status, body);
        }
        if (isPlanChanged) await client.query('UPDATE user_settings SET settings = $1 WHERE user_id = $2', [JSON.stringify(settings), userId]);
        await client.query('COMMIT');
        return respond(status, { ...body, plan: isPlanChanged ? settings.dynamicPlanData : null });
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

module.exports = { runWithSettings, loadLastDoneAt, respond };
