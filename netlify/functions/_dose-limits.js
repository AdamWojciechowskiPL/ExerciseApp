// netlify/functions/_dose-limits.js
'use strict';

/**
 * Limity dawki po stronie serwera: zapis i odczyt zdarzeń oraz zastosowanie w planie.
 * Limitów nie przechowujemy. Wynikają z odtworzenia zdarzeń, więc usunięcie treningu
 * albo zmiana oceny w historii cofa limit. Reguły: shared/dose-limits-core.js.
 */

const core = require('../../shared/dose-limits-core.js');
const { PHASE_IDS } = require('./_phase-catalog.js');

const DEFAULT_MAX_REPS = 25; // jak GLOBAL_MAX_REPS w generate-plan/engine.js

// created_at to data treningu, więc zmiana oceny w starej sesji nie przebija nowszych ocen.
async function loadLimitEvents(client, userId, exerciseIds = null) {
    const filter = exerciseIds ? 'AND exercise_id = ANY($2)' : '';
    const res = await client.query(`
        SELECT event_id, exercise_id, session_id, kind, unit, sets, set_value, total_value, phase, created_at
        FROM user_exercise_limit_events WHERE user_id = $1 ${filter} ORDER BY created_at, event_id
    `, exerciseIds ? [userId, exerciseIds] : [userId]);
    return res?.rows || [];
}

// Tabela zdarzeń nie ma klucza obcego, więc wywołujący musi wcześniej zablokować ćwiczenie (loadExercise, keepExistingExercises).
async function insertLimitEvent(client, userId, event) {
    await client.query(`
        INSERT INTO user_exercise_limit_events (user_id, exercise_id, session_id, kind, unit, sets, set_value, total_value, phase, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `, [
        userId, event.exercise_id, event.session_id ?? null, event.kind, event.unit ?? null, event.sets ?? null,
        event.set_value ?? null, event.total_value ?? null, event.phase ?? null, event.created_at || new Date().toISOString()
    ]);
}

const byTime = (a, b) => new Date(a.created_at) - new Date(b.created_at);
const maximumOf = (exercise) => ({
    sec: Number(exercise?.max_recommended_duration) || 0,
    reps: Number(exercise?.max_recommended_reps) || DEFAULT_MAX_REPS
});

/** Limity jednego ćwiczenia; sortowanie jest stabilne, więc przy tej samej dacie liczy się kolejność zapisu. */
const foldFor = (events, exercise) => core.foldEvents([...events].sort(byTime), maximumOf(exercise));

/** { [exerciseId]: limity } tylko dla ćwiczeń, które mają jakikolwiek limit. */
function buildLimits(events, exercises) {
    const exercisesById = new Map(exercises.map((ex) => [String(ex.id), ex]));
    const eventsById = new Map();
    for (const event of events) {
        const id = String(event.exercise_id);
        if (!eventsById.has(id)) eventsById.set(id, []);
        eventsById.get(id).push(event);
    }
    const limits = {};
    for (const [id, exerciseEvents] of eventsById) {
        const folded = foldFor(exerciseEvents, exercisesById.get(id));
        if (core.hasLimits(folded)) limits[id] = folded;
    }
    return limits;
}

async function loadLimitsFor(client, userId, exercise) {
    return foldFor(await loadLimitEvents(client, userId, [exercise.id]), exercise);
}

/** Do zapisu danych ćwiczenia: blokada do końca transakcji nie pozwala go w tym czasie usunąć. */
const loadExercise = async (client, id) => (await client.query('SELECT * FROM exercises WHERE id = $1 FOR KEY SHARE', [id])).rows[0] || null;

async function loadExerciseMaximums(client, ids) {
    if (ids.length === 0) return [];
    const res = await client.query('SELECT id, name, max_recommended_duration, max_recommended_reps FROM exercises WHERE id = ANY($1)', [ids]);
    return res.rows;
}

async function loadAllLimits(client, userId) {
    const events = await loadLimitEvents(client, userId);
    return buildLimits(events, await loadExerciseMaximums(client, [...new Set(events.map((event) => event.exercise_id))]));
}

/** Przy bólu, w lżejszych fazach i przy ograniczeniach zdrowotnych dolna granica nie może podnosić dawki. */
function isFloorProtected(ctx, phaseId) {
    const hasHealthCondition = (ctx?.healthConditions || []).some((condition) => condition && condition !== 'none');
    return Boolean(ctx?.isSevere || ctx?.hasCardiometabolicCondition || hasHealthCondition)
        || ['amber', 'red'].includes(ctx?.painStatus)
        || [PHASE_IDS.REHAB, PHASE_IDS.DELOAD].includes(phaseId);
}

/**
 * Ćwiczenie planu z dawką zgodną z limitami. Dawka sprzed limitów zostaje w plannedDose,
 * żeby po podniesieniu albo skasowaniu limitu można ją było przywrócić bez układania planu od nowa.
 */
function withLimits(ex, limits, floorContext) {
    const { plannedDose, limitedByCeiling: _wasLimited, ...rest } = ex;
    const base = plannedDose ? { ...rest, ...plannedDose } : rest;
    const dose = core.applyLimits(base, limits, floorContext);
    if (dose.sets === String(base.sets) && dose.reps_or_time === base.reps_or_time) return base;
    return {
        ...base,
        sets: dose.sets,
        reps_or_time: dose.reps_or_time,
        plannedDose: { sets: base.sets, reps_or_time: base.reps_or_time },
        ...(dose.isCapped && { limitedByCeiling: true })
    };
}

module.exports = {
    loadLimitEvents, insertLimitEvent, foldFor, buildLimits, loadLimitsFor, loadAllLimits,
    loadExercise, loadExerciseMaximums, isFloorProtected, withLimits
};
