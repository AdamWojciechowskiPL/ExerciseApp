// netlify/functions/adaptation-decision.js
'use strict';

/**
 * Odpowiedź użytkownika na pytanie po treningu: łatwiejszy wariant, trudniejszy wariant albo wyższy sufit dawki.
 * Odpowiedź wskazuje trening i jednostkę z pytania. Gdy od tamtej pory doszła nowsza ocena, ręczna zmiana limitu
 * albo odpowiedź, niczego nie zmieni.
 */

const core = require('../../shared/dose-limits-core.js');
const { runWithSettings, loadLastDoneAt, respond } = require('./_settings-transaction.js');
const { loadLimitEvents, insertLimitEvent, loadAllLimits, loadExercise, foldFor } = require('./_dose-limits.js');
const { keepExistingExercises } = require('./_stats-helper.js');
const { applyLimitsToPlan, replaceInPlan } = require('./_plan-patch.js');
const { activePhaseId, loadClinicalState, findVariant, saveVariantOverride } = require('./_exercise-variants.js');

const TYPES = ['raise', 'devolution', 'evolution'];
const EASY_RATINGS_TO_PROMOTE = 2;
// Zapisywane po każdej odpowiedzi o wariant, także po zgodzie. Nazwa jest w ograniczeniu CHECK tabeli (skrypt A).
const VARIANT_ANSWERED = 'promotion_declined';
const RATINGS = ['hard', 'easy'];
const MANUAL_CHANGES = ['manual', 'clear', 'clear_ceiling', 'clear_floor'];
const CLOSING_KINDS = [...RATINGS, ...MANUAL_CHANGES, VARIANT_ANSWERED];
const notCurrent = { status: 409, body: { error: 'DECISION_NOT_CURRENT' } };

const isFrom = (event, { sessionId, unit }) => Boolean(event) && String(event.session_id) === String(sessionId) && event.unit === unit;
const lastOf = (events, kinds) => events.filter((event) => kinds.includes(event.kind)).pop();

function isVariantQuestionCurrent({ type, ...question }, events, exercise) {
    const last = lastOf(events, CLOSING_KINDS);
    if (!isFrom(last, question)) return false;
    if (type === 'devolution') {
        if (last.kind !== 'hard') return false;
        return Boolean(foldFor(events.slice(0, events.indexOf(last)), exercise)[last.unit].ceiling);
    }
    const recent = events.filter((event) => [...RATINGS, 'clear'].includes(event.kind)).slice(-EASY_RATINGS_TO_PROMOTE);
    const declinedAt = foldFor(events, exercise)[last.unit].promotionDeclinedAt;
    return recent.length === EASY_RATINGS_TO_PROMOTE
        && recent.every((event) => event.kind === 'easy' && (!declinedAt || new Date(event.created_at) > new Date(declinedAt)));
}

async function decideRaise({ client, userId, settings }, exercise, events, question, isAccepted) {
    const { unit } = question;
    const { ceiling, successes } = foldFor(events, exercise)[unit];
    const done = [...events].reverse().find((event) => event.kind === 'success' && event.unit === unit);
    if (!ceiling || successes < core.SUCCESSES_TO_RAISE || !isFrom(done, question)) return notCurrent;

    const decision = {
        exercise_id: exercise.id, session_id: done.session_id, kind: isAccepted ? 'raise' : 'raise_declined',
        unit, sets: done.sets, set_value: done.set_value, total_value: done.total_value, phase: activePhaseId(settings),
        created_at: laterThan(done)
    };
    await insertLimitEvent(client, userId, decision);
    const updated = foldFor([...events, decision], exercise);
    const isPlanChanged = isAccepted
        && applyLimitsToPlan(settings.dynamicPlanData, exercise.id, updated, await loadLastDoneAt(client, userId, exercise.id));
    return { body: { limits: await loadAllLimits(client, userId) }, isPlanChanged };
}

// Zegar telefonu może się spieszyć, a decyzja musi być późniejsza od treningu, którego dotyczy.
const laterThan = (event) => new Date(Math.max(Date.now(), new Date(event.created_at).getTime() + 1)).toISOString();

async function decideVariant({ client, userId, settings }, exercise, events, question, isAccepted) {
    const { type } = question;
    if (!isVariantQuestionCurrent(question, events, exercise)) return notCurrent;
    const rating = lastOf(events, RATINGS);
    const closeQuestion = () => insertLimitEvent(client, userId, {
        exercise_id: exercise.id, session_id: rating.session_id, kind: VARIANT_ANSWERED, unit: rating.unit, created_at: laterThan(rating)
    });
    if (!isAccepted) {
        await closeQuestion();
        return { body: {} };
    }

    const clinicalState = await loadClinicalState(client, userId, settings);
    if (type === 'evolution' && clinicalState.painStatus !== 'green') return notCurrent;
    const variant = await findVariant(client, clinicalState, exercise.id, type);
    if (!variant || (await keepExistingExercises(client, [variant.id])).length === 0) return notCurrent;
    await saveVariantOverride(client, userId, exercise.id, variant.id, type);
    await closeQuestion();
    const isPlanChanged = replaceInPlan(settings.dynamicPlanData, exercise.id, [variant], clinicalState, await loadAllLimits(client, userId));
    return { body: { override: { originalId: exercise.id, replacementId: variant.id } }, isPlanChanged };
}

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };
    try {
        const { exerciseId, type, sessionId, unit, accept } = JSON.parse(event.body);
        const isValid = exerciseId && sessionId && TYPES.includes(type) && ['sec', 'reps'].includes(unit) && typeof accept === 'boolean';
        if (!isValid) return respond(400, { error: 'Invalid decision' });
        return await runWithSettings(event, async (context) => {
            const exercise = await loadExercise(context.client, exerciseId);
            if (!exercise) return { status: 404, body: { error: 'Exercise not found' } };
            const events = await loadLimitEvents(context.client, context.userId, [exercise.id]);
            const decide = type === 'raise' ? decideRaise : decideVariant;
            return decide(context, exercise, events, { type, sessionId, unit }, accept);
        });
    } catch (error) {
        console.error('Adaptation Decision Error:', error);
        return respond(500, { error: error.message });
    }
};
