// netlify/functions/garmin-upload.js
// Wysyła zakończony trening właściciela do Garmin Connect.
// Przeglądarka podaje tylko identyfikator sesji; plik powstaje z rekordu w bazie.
'use strict';

const { pool, getUserIdFromEvent } = require('./_auth-helper.js');
const { getConfig, getAvailability, sendActivity } = require('./_garmin-client.js');
const { buildFitActivity } = require('./_fit-activity.js');
const { completedSets, toFitSet, buildDescription } = require('./_garmin-exercises.js');

// Dłużej niż limit funkcji Netlify (60 s): starszy stan „wysyłanie” oznacza przerwaną funkcję.
const STALE_SENDING_MS = 2 * 60 * 1000;
const MAX_UTC_OFFSET_MIN = 14 * 60;
const WEEKDAY_TITLE = /^Trening (poniedziałek|wtorek|środa|czwartek|piątek|sobota|niedziela)(?![\p{L}])/u;

const json = (statusCode, body) => ({
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body)
});

// Tytuły protokołów i faz mówią o bólu i częściach ciała, więc wychodzi tylko nazwa z listy dozwolonych.
function activityName(trainingTitle) {
    const match = WEEKDAY_TITLE.exec(String(trainingTitle || ''));
    return match ? `Trening ${match[1]}` : 'Trening ExerciseApp';
}

function buildActivity(row, utcOffsetMinutes) {
    const sessionData = row.session_data || {};
    const startedAt = new Date(row.started_at);
    const elapsedSeconds = (new Date(row.completed_at) - startedAt) / 1000;
    if (!(elapsedSeconds > 0) || (sessionData.status && sessionData.status !== 'completed')) return null;

    const net = Number(sessionData.netDurationSeconds);
    const offset = Number(utcOffsetMinutes);
    const sets = completedSets(sessionData.sessionLog);
    return {
        name: activityName(sessionData.trainingTitle),
        sets,
        description: buildDescription(sets),
        startedAt,
        elapsedSeconds,
        timerSeconds: net > 0 ? Math.min(net, elapsedSeconds) : elapsedSeconds,
        utcOffsetMinutes: Number.isInteger(offset) && Math.abs(offset) <= MAX_UTC_OFFSET_MIN ? offset : 0
    };
}

function currentState(garmin, now = Date.now()) {
    if (garmin?.status !== 'sending') return garmin;
    return now - Date.parse(garmin.updatedAt) < STALE_SENDING_MS ? garmin : { ...garmin, status: 'unknown', code: 'unknown' };
}

const newState = ({ status, code }) => ({ status, code, updatedAt: new Date().toISOString() });

const writeState = (client, userId, sessionId, state) => client.query(
    `UPDATE training_sessions SET session_data = jsonb_set(session_data, '{garmin}', $1::jsonb)
     WHERE session_id = $2 AND user_id = $3`,
    [JSON.stringify(state), sessionId, userId]
);

// Blokada wiersza sprawia, że z dwóch równoczesnych kliknięć wysyła tylko jedno.
async function claimSession(userId, sessionId, { confirmResend, utcOffsetMinutes }) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const finish = async (outcome) => {
            await client.query('ROLLBACK');
            return outcome;
        };

        const res = await client.query(
            `SELECT started_at, completed_at, session_data FROM training_sessions
             WHERE session_id = $1 AND user_id = $2 FOR UPDATE`,
            [sessionId, userId]
        );
        if (res.rowCount === 0) return await finish({ response: json(404, { error: 'Session not found' }) });

        const state = currentState(res.rows[0].session_data?.garmin);
        const isBlocked = state?.status === 'sent' || state?.status === 'sending'
            || (state?.status === 'unknown' && !confirmResend);
        if (isBlocked) return await finish({ response: json(200, { garmin: state }) });

        const activity = buildActivity(res.rows[0], utcOffsetMinutes);
        if (!activity) return await finish({ response: json(400, { error: 'Session is not a completed training' }) });

        await writeState(client, userId, sessionId, newState({ status: 'sending', code: 'sending' }));
        await client.query('COMMIT');
        return { activity };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

// Bez mapowania (np. przed uruchomieniem SQL) trening i tak wychodzi, tylko z seriami „nieznanymi”.
async function loadExerciseMapping(sets) {
    const ids = [...new Set(sets.map((set) => set.exerciseId).filter(Boolean))];
    if (ids.length === 0) return new Map();
    try {
        const client = await pool.connect();
        try {
            const res = await client.query(
                'SELECT id, garmin_category, garmin_exercise FROM exercises WHERE id = ANY($1) AND garmin_category IS NOT NULL',
                [ids]
            );
            return new Map(res.rows.map((row) => [row.id, { category: row.garmin_category, exercise: row.garmin_exercise }]));
        } finally {
            client.release();
        }
    } catch (error) {
        console.error('[garmin] Cannot read exercise mapping:', error.message);
        return new Map();
    }
}

async function saveOutcome(userId, sessionId, state) {
    try {
        const client = await pool.connect();
        try {
            await writeState(client, userId, sessionId, state);
        } finally {
            client.release();
        }
    } catch (error) {
        // Stan zostaje „wysyłanie” i po chwili będzie traktowany jako niejednoznaczny.
        console.error('[garmin] Cannot save upload state:', error.message);
    }
}

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };

    let userId;
    try {
        // Nagłówek x-dev-user-id nie wystarcza: liczy się wyłącznie zweryfikowany token Auth0.
        userId = await getUserIdFromEvent(event, { allowDevHeader: false });
    } catch (_) {
        return json(401, { error: 'Unauthorized' });
    }

    const availability = getAvailability(userId);
    if (availability === 'forbidden') return json(403, { error: 'Garmin integration is not available for this account' });
    if (availability !== 'ready') return json(409, { error: 'Garmin integration is not configured' });

    let body;
    try { body = JSON.parse(event.body); } catch (_) { return json(400, { error: 'Invalid JSON' }); }
    const sessionId = String(body?.sessionId ?? '');
    if (!/^\d{1,18}$/.test(sessionId)) return json(400, { error: 'Missing sessionId' });

    try {
        const claim = await claimSession(userId, sessionId, {
            confirmResend: body.confirmResend === true,
            utcOffsetMinutes: body.utcOffsetMinutes
        });
        if (claim.response) return claim.response;

        const mapping = await loadExerciseMapping(claim.activity.sets);
        let outcome;
        try {
            outcome = await sendActivity({
                config: getConfig(),
                file: buildFitActivity({
                    ...claim.activity,
                    sets: claim.activity.sets.map((set) => toFitSet(set, mapping.get(set.exerciseId)))
                }),
                fileName: `exerciseapp-${sessionId}.fit`,
                details: {
                    name: claim.activity.name,
                    description: claim.activity.description,
                    start_time: claim.activity.startedAt.toISOString()
                }
            });
        } catch (error) {
            console.error('[garmin] Send failed:', error.message);
            outcome = { status: 'unknown', code: 'unknown' };
        }

        const state = newState(outcome);
        await saveOutcome(userId, sessionId, state);
        return json(200, { garmin: state });
    } catch (error) {
        console.error('[garmin] Handler error:', error.message);
        return json(500, { error: 'Server error' });
    }
};

module.exports.activityName = activityName;
