// netlify/functions/manage-blacklist.js
'use strict';

const { pool, getUserIdFromEvent } = require('./_auth-helper.js');
const { runWithSettings, respond } = require('./_settings-transaction.js');
const { loadAllLimits, loadExercise } = require('./_dose-limits.js');
const { replaceInPlan } = require('./_plan-patch.js');
const { findSubstitutes, loadClinicalState } = require('./_exercise-variants.js');

const ADD_TO_BLACKLIST = `INSERT INTO user_exercise_blacklist (user_id, exercise_id, preferred_replacement_id)
    VALUES ($1, $2, $3)
    ON CONFLICT (user_id, exercise_id) DO UPDATE SET preferred_replacement_id = EXCLUDED.preferred_replacement_id`;

// Przy wymianie ćwiczenia zamiennik wybrał użytkownik i telefon już go wstawił; bez niego plan poprawia serwer.
async function addToBlacklist({ client, userId, settings }, exerciseId, replacementId) {
    await client.query(ADD_TO_BLACKLIST, [userId, exerciseId, replacementId || null]);
    const exercise = replacementId ? null : await loadExercise(client, exerciseId);
    if (!exercise) return { body: { message: 'Added' } };

    const clinicalState = await loadClinicalState(client, userId, settings);
    const substitutes = await findSubstitutes(client, clinicalState, exercise);
    const isPlanChanged = replaceInPlan(settings.dynamicPlanData, exerciseId, substitutes, clinicalState, await loadAllLimits(client, userId));
    return { body: { message: 'Added' }, isPlanChanged };
}

async function withClient(event, work) {
    const userId = await getUserIdFromEvent(event);
    const client = await pool.connect();
    try { return await work(client, userId); } finally { client.release(); }
}

exports.handler = async (event) => {
    try {
        if (event.httpMethod === 'GET') {
            return await withClient(event, async (client, userId) => {
                const result = await client.query('SELECT exercise_id FROM user_exercise_blacklist WHERE user_id = $1', [userId]);
                return respond(200, result.rows.map((row) => row.exercise_id));
            });
        }
        if (event.httpMethod === 'POST') {
            const { exerciseId, replacementId } = JSON.parse(event.body);
            return await runWithSettings(event, (context) => addToBlacklist(context, exerciseId, replacementId));
        }
        if (event.httpMethod === 'DELETE') {
            const { exerciseId } = JSON.parse(event.body);
            return await withClient(event, async (client, userId) => {
                await client.query('DELETE FROM user_exercise_blacklist WHERE user_id = $1 AND exercise_id = $2', [userId, exerciseId]);
                return respond(200, { message: 'Removed' });
            });
        }
        return { statusCode: 405, body: 'Method Not Allowed' };
    } catch (error) {
        console.error('Blacklist API Error:', error);
        return respond(500, { error: error.message });
    }
};
