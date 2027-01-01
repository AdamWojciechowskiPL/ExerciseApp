// netlify/functions/exercise-limits.js
'use strict';

/** Zmiana limitów z katalogu: ręczny sufit, kasowanie limitów i cofnięcie zamiany wariantu. */

const { MINIMUM } = require('../../shared/dose-limits-core.js');
const { runWithSettings, loadLastDoneAt, respond } = require('./_settings-transaction.js');
const { insertLimitEvent, loadAllLimits, loadExercise, loadLimitsFor } = require('./_dose-limits.js');
const { applyLimitsToPlan } = require('./_plan-patch.js');

const MAX_VALUE = 36000;

function toManualEvent({ unit, set, total }) {
    const minimum = MINIMUM[unit];
    const isValid = minimum && [set, total].every((value) => Number.isInteger(value) && value >= minimum && value <= MAX_VALUE) && total >= set;
    return isValid ? { kind: 'manual', unit, sets: 1, set_value: set, total_value: total } : null;
}

const EVENT_BUILDERS = {
    set_ceiling: toManualEvent,
    clear: () => ({ kind: 'clear' }),
    clear_ceiling: ({ unit }) => (MINIMUM[unit] ? { kind: 'clear_ceiling', unit } : null),
    clear_floor: ({ unit }) => (MINIMUM[unit] ? { kind: 'clear_floor', unit } : null)
};

async function restoreVariant({ client, userId }, exerciseId) {
    await client.query('DELETE FROM user_plan_overrides WHERE user_id = $1 AND original_exercise_id = $2', [userId, exerciseId]);
    return { body: {} };
}

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };
    try {
        const { exerciseId, action, ...values } = JSON.parse(event.body);
        if (!exerciseId) return respond(400, { error: 'Missing exerciseId' });
        if (action === 'restore_variant') return await runWithSettings(event, (context) => restoreVariant(context, exerciseId));

        const change = Object.hasOwn(EVENT_BUILDERS, action) ? EVENT_BUILDERS[action](values) : null;
        if (!change) return respond(400, { error: 'Invalid limit change' });

        return await runWithSettings(event, async ({ client, userId, settings }) => {
            const exercise = await loadExercise(client, exerciseId);
            if (!exercise) return { status: 404, body: { error: 'Exercise not found' } };
            await insertLimitEvent(client, userId, { ...change, exercise_id: exercise.id });
            if (action === 'clear') {
                await client.query('UPDATE user_exercise_preferences SET difficulty_rating = 0 WHERE user_id = $1 AND exercise_id = $2', [userId, exercise.id]);
            }
            const limits = await loadLimitsFor(client, userId, exercise);
            const isPlanChanged = applyLimitsToPlan(settings.dynamicPlanData, exercise.id, limits, await loadLastDoneAt(client, userId, exercise.id));
            return { body: { limits: await loadAllLimits(client, userId) }, isPlanChanged };
        });
    } catch (error) {
        console.error('Exercise Limits Error:', error);
        return respond(500, { error: error.message });
    }
};
