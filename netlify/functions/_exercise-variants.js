// netlify/functions/_exercise-variants.js
'use strict';

/** Zamienniki ćwiczeń: tylko takie, na które pozwalają sprzęt, reguły kliniczne, czarna lista i faza. */

const { checkExerciseAvailability } = require('./_clinical-rule-engine.js');
const { PAIN_HISTORY_SESSIONS, analyzePainResponse } = require('./_pain-monitoring.js');
const { getPhaseConfig } = require('./_phase-catalog.js');
const { normalizeExerciseRow, safeBuildUserContext, validateExerciseRecord, calculatePhaseFit } = require('./generate-plan/engine.js');

const REPLACING_TYPES = ['evolution', 'devolution'];

const activePhaseId = (settings) => settings?.phase_manager?.override?.mode || settings?.phase_manager?.current_phase_stats?.phase_id || null;

/** Stan użytkownika, na podstawie którego wolno zaproponować zamiennik. */
async function loadClinicalState(client, userId, settings) {
    const userData = settings?.wizardData || {};
    const sessions = await client.query(
        `SELECT completed_at, session_data->'feedback' as feedback FROM training_sessions WHERE user_id = $1 ORDER BY completed_at DESC LIMIT ${PAIN_HISTORY_SESSIONS}`, [userId]
    );
    const blacklist = await client.query('SELECT exercise_id FROM user_exercise_blacklist WHERE user_id = $1', [userId]);
    const pain = analyzePainResponse(sessions.rows, { painAnswersAt: settings?.pain_answers_at });
    const ctx = safeBuildUserContext(userData, pain);
    blacklist.rows.forEach((row) => ctx.blockedIds.add(row.exercise_id));
    const phaseId = activePhaseId(settings);
    return { userData, ctx, painStatus: pain.painStatus, phaseContext: { phaseId, config: getPhaseConfig(phaseId) } };
}

/** Czy reguły kliniczne, sprzęt i czarna lista pozwalają zostawić ćwiczenie w ułożonym planie. Faza nie ma tu znaczenia. */
function isClinicallyAllowed(row, { userData, ctx }) {
    const exercise = normalizeExerciseRow(row, userData.exercise_experience);
    return validateExerciseRecord(exercise).valid && checkExerciseAvailability(exercise, ctx).allowed;
}

/** Znormalizowane ćwiczenie albo null, gdy teraz nie wolno go użyć. */
function toAllowedVariant(row, clinicalState) {
    if (!row || !isClinicallyAllowed(row, clinicalState)) return null;
    const exercise = normalizeExerciseRow(row, clinicalState.userData.exercise_experience);
    return calculatePhaseFit(exercise, clinicalState.phaseContext) > 0 ? exercise : null;
}

async function findVariant(client, clinicalState, exerciseId, type) {
    const res = type === 'devolution'
        ? await client.query('SELECT * FROM exercises WHERE next_progression_id = $1 ORDER BY difficulty_level DESC LIMIT 1', [exerciseId])
        : await client.query('SELECT * FROM exercises WHERE id = (SELECT next_progression_id FROM exercises WHERE id = $1)', [exerciseId]);
    return toAllowedVariant(res.rows[0], clinicalState);
}

/** Dozwolone ćwiczenia z tej samej kategorii, od najbliższego poziomem trudności; przy remisie łatwiejsze. */
async function findSubstitutes(client, clinicalState, exercise) {
    const res = await client.query('SELECT * FROM exercises WHERE category_id = $1', [exercise.category_id]);
    const level = Number(exercise.difficulty_level) || 1;
    return res.rows
        .filter((row) => String(row.id) !== String(exercise.id))
        .map((row) => toAllowedVariant(row, clinicalState))
        .filter(Boolean)
        .sort((a, b) => (Math.abs(a.difficulty_level - level) - Math.abs(b.difficulty_level - level)) || (a.difficulty_level - b.difficulty_level));
}

async function saveVariantOverride(client, userId, exerciseId, replacementId, type) {
    if (!REPLACING_TYPES.includes(type)) throw new Error(`Unknown variant change: ${type}`);
    await client.query(`
        INSERT INTO user_plan_overrides (user_id, original_exercise_id, replacement_exercise_id, adjustment_type, reason, updated_at)
        VALUES ($1, $2, $3, $4, 'Accepted by user', CURRENT_TIMESTAMP)
        ON CONFLICT (user_id, original_exercise_id) DO UPDATE SET
            replacement_exercise_id = EXCLUDED.replacement_exercise_id,
            adjustment_type = EXCLUDED.adjustment_type,
            reason = EXCLUDED.reason,
            updated_at = CURRENT_TIMESTAMP
    `, [userId, exerciseId, replacementId, type]);
}

module.exports = { activePhaseId, isClinicallyAllowed, loadClinicalState, findVariant, findSubstitutes, saveVariantOverride };
