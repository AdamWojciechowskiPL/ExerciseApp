'use strict';

const core = require('../../../shared/dose-limits-core.js');
const { isExplicitlyEasy, isExplicitlyHard } = require('../_pain-monitoring.js');
const { insertLimitEvent, loadLimitEvents, loadExerciseMaximums, foldFor } = require('../_dose-limits.js');
const { keepExistingExercises } = require('../_stats-helper.js');
const { applyLimitsToPlan } = require('../_plan-patch.js');
const { findVariant, loadClinicalState } = require('../_exercise-variants.js');

const idOf = (log) => String(log.exerciseId || log.id || '');

function groupByExercise(sessionLog) {
    const groups = new Map();
    for (const log of sessionLog || []) {
        const id = idOf(log);
        if (!id || log.isRest) continue;
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push(log);
    }
    return groups;
}

/**
 * Zdarzenie wynikające z wykonanego ćwiczenia albo null. Liczy się tylko jawna ocena;
 * bez oceny trening może jedynie potwierdzić, że dawka przy suficie jest do wykonania.
 */
function describeEvent(logs, limits, { isPainfulToday }) {
    const performance = core.describePerformance(logs);
    if (!performance || !core.isLimitable(logs[0])) return null;
    const { unit, value, performed } = performance;
    const build = (kind, sets, set, total) => ({ kind, unit, sets, set_value: set, total_value: total });

    if (logs.some(isExplicitlyHard)) {
        const ceiling = core.ceilingAfterHard(performed, unit, value);
        return { ...build('hard', performance.n, ceiling.set, ceiling.total), isWithinCeiling: isWithin(performance, limits[unit].ceiling) };
    }
    if (logs.some(isExplicitlyEasy)) {
        const dose = core.provenDose(performance);
        return dose && build('easy', dose.sets, dose.value, dose.sets * dose.value);
    }
    if (!isPainfulToday && core.isSuccessfulUnder(performance, limits[unit].ceiling)) {
        return build('success', performance.n, value, performance.n * value);
    }
    return null;
}

const isWithin = (performance, ceiling) => Boolean(ceiling) && core.fitsUnder(performance.n, performance.value, ceiling);

/** „Za łatwe” także w poprzednim treningu z tym ćwiczeniem, o ile od tamtej pory nie odmówiono trudniejszego wariantu. */
function wasEasyLastTime(exerciseId, previousSessions, declinedAt) {
    for (const session of previousSessions) {
        const logs = (session.logs || []).filter((log) => idOf(log) === exerciseId && log.status !== 'skipped');
        if (logs.length === 0) continue;
        const isSinceDecision = !declinedAt || new Date(session.completed_at) > new Date(declinedAt);
        return isSinceDecision && logs.some(isExplicitlyEasy) && !logs.some(isExplicitlyHard);
    }
    return false;
}

const describeLimit = (limit) => limit && { set: limit.set, total: limit.total };

/** Zapisuje oceny z treningu jako limity, poprawia ułożony plan i zbiera pytania do użytkownika. */
async function applySessionToLimits(client, userId, { sessionId, completedAt, sessionLog, phaseId, settings, progressContext }) {
    const groups = groupByExercise(sessionLog);
    const result = { proposals: [], limitChanges: [], isPlanChanged: false };
    if (groups.size === 0) return result;

    const ids = [...groups.keys()];
    const exercises = new Map((await loadExerciseMaximums(client, ids)).map((ex) => [String(ex.id), ex]));
    const allEvents = await loadLimitEvents(client, userId, ids);
    let clinicalState = null;
    const proposeVariant = async (exercise, type, unit) => {
        clinicalState ||= await loadClinicalState(client, userId, settings);
        const variant = await findVariant(client, clinicalState, exercise.id, type);
        if (variant) result.proposals.push({ type, sessionId, unit, exerciseId: exercise.id, name: exercise.name, replacementId: variant.id, replacementName: variant.name });
    };

    for (const [id, logs] of groups) {
        const exercise = exercises.get(id);
        if (!exercise) continue;
        const events = allEvents.filter((event) => String(event.exercise_id) === id);
        const event = describeEvent(logs, foldFor(events, exercise), progressContext);
        if (!event) continue;

        const stored = { ...event, exercise_id: id, session_id: sessionId, phase: phaseId, created_at: completedAt };
        await insertLimitEvent(client, userId, stored);
        const limits = foldFor([...events, stored], exercise);
        const limit = limits[event.unit];

        if (event.kind === 'success') {
            if (limit.successes >= core.SUCCESSES_TO_RAISE) {
                result.proposals.push({ type: 'raise', sessionId, exerciseId: id, name: exercise.name, unit: event.unit, ceiling: describeLimit(limit.ceiling) });
            }
            continue;
        }

        result.limitChanges.push({ kind: event.kind, exerciseId: id, name: exercise.name, unit: event.unit, ceiling: describeLimit(limit.ceiling), floor: describeLimit(limit.floor) });
        if (applyLimitsToPlan(settings.dynamicPlanData, id, limits, completedAt)) result.isPlanChanged = true;
        if (event.kind === 'hard' && event.isWithinCeiling) await proposeVariant(exercise, 'devolution', event.unit);
        const lastRating = events.filter((item) => ['hard', 'easy', 'clear'].includes(item.kind)).pop();
        if (event.kind === 'easy' && lastRating?.kind === 'easy' && progressContext.painStatus === 'green'
            && wasEasyLastTime(id, progressContext.previousSessions, limit.promotionDeclinedAt)) await proposeVariant(exercise, 'evolution', event.unit);
    }
    return result;
}

/** Zmiana oceny w historii: zdarzenia tej sesji liczymy od nowa, z datą treningu. Zwraca nowe limity ćwiczenia. */
async function rebuildSessionEvents(client, userId, { sessionId, completedAt, sessionLog, exerciseId, phaseId, isPainfulToday }) {
    await keepExistingExercises(client, [exerciseId]);
    await client.query('DELETE FROM user_exercise_limit_events WHERE user_id = $1 AND session_id = $2 AND exercise_id = $3', [userId, String(sessionId), exerciseId]);
    const [exercise] = await loadExerciseMaximums(client, [exerciseId]);
    const logs = groupByExercise(sessionLog).get(String(exerciseId));
    const events = await loadLimitEvents(client, userId, [exerciseId]);
    if (!exercise || !logs) return foldFor(events, exercise);

    const earlier = events.filter((event) => new Date(event.created_at) < new Date(completedAt));
    const event = describeEvent(logs, foldFor(earlier, exercise), { isPainfulToday });
    if (!event) return foldFor(events, exercise);
    const stored = { ...event, exercise_id: exerciseId, session_id: sessionId, phase: phaseId, created_at: completedAt };
    await insertLimitEvent(client, userId, stored);
    return foldFor([...events, stored], exercise);
}

module.exports = { applySessionToLimits, rebuildSessionEvents };
