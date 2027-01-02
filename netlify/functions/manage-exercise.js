// netlify/functions/manage-exercise.js
'use strict';

/** Zarządzanie bazą ćwiczeń z Atlasu. Dostęp ma tylko właściciel aplikacji (GARMIN_OWNER_USER_ID). */

const { getUserIdFromEvent } = require('./_auth-helper.js');
const { runWithSettings, respond } = require('./_settings-transaction.js');
const { isOwner } = require('./_owner.js');
const { COLUMNS, buildRecord, findRecordErrors, checkProgression, findClinicalWarnings, findNameError, buildExerciseId } = require('./_exercise-record.js');
const { loadAllLimits } = require('./_dose-limits.js');
const { findSubstitutes, isClinicallyAllowed, loadClinicalState } = require('./_exercise-variants.js');
const { countPlanDays, refreshInPlan, replaceInPlan } = require('./_plan-patch.js');
const { normalizeExerciseRow } = require('./generate-plan/engine.js');

const PROGRESSION_FIELDS = ['next_progression_id', 'difficulty_level', 'spine_load_level', 'knee_load_level', 'shoulder_load_level'];
const CLINICAL_FIELDS = ['position', 'impact_level', 'is_foot_loading', 'spine_motion_profile', 'tolerance_tags'];
const FOREIGN_KEY_VIOLATION = '23503';
const UNIQUE_VIOLATION = '23505';
const MAX_ID_SUFFIX = 99;

// Zależne wiersze wszystkich użytkowników. Historia treningów zostaje: ma własne nazwy ćwiczeń.
const DELETE_DEPENDENTS = [
    'DELETE FROM user_exercise_limit_events WHERE exercise_id = $1',
    'DELETE FROM user_exercise_preferences WHERE exercise_id = $1',
    'DELETE FROM user_exercise_stats WHERE exercise_id = $1',
    'DELETE FROM user_plan_overrides WHERE original_exercise_id = $1 OR replacement_exercise_id = $1',
    'DELETE FROM user_exercise_blacklist WHERE exercise_id = $1',
    'UPDATE user_exercise_blacklist SET preferred_replacement_id = NULL WHERE preferred_replacement_id = $1',
    'UPDATE exercises SET next_progression_id = NULL, updated_at = now() WHERE next_progression_id = $1'
];

const NOT_FOUND = { status: 404, body: { error: 'Nie ma takiego ćwiczenia.' } };
const CONFLICT = { status: 409, body: { code: 'conflict', error: 'Ćwiczenie zmieniono w międzyczasie. Wczytaj je ponownie.' } };

// Wersja jako tekst: data w JavaScript gubi mikrosekundy.
async function loadRow(client, id, { isLocked = false } = {}) {
    const res = await client.query(`SELECT *, updated_at::text AS version FROM exercises WHERE id = $1${isLocked ? ' FOR UPDATE' : ''}`, [id]);
    return res.rows[0] || null;
}

const loadOthers = async (client, id) => (await client.query(
    `SELECT id, name, ${PROGRESSION_FIELDS.join(', ')} FROM exercises WHERE id <> $1`, [id]
)).rows;

async function isIdUsed(client, id) {
    const inCatalog = await client.query('SELECT 1 FROM exercises WHERE id = $1', [id]);
    if (inCatalog.rows.length > 0) return true;
    // Id usuniętego ćwiczenia zostaje w historii; nowe ćwiczenie nie może jej przejąć.
    const inHistory = await client.query(`SELECT 1 FROM training_sessions WHERE session_data->'sessionLog' @> $1::jsonb LIMIT 1`, [JSON.stringify([{ exerciseId: id }])]);
    return inHistory.rows.length > 0;
}

async function findFreeId(client, name) {
    const base = buildExerciseId(name);
    for (let suffix = 1; suffix <= MAX_ID_SUFFIX; suffix++) {
        const id = suffix === 1 ? base : `${base}${suffix}`;
        if (!await isIdUsed(client, id)) return id;
    }
    throw new Error(`No free exercise id for ${base}`);
}

const refuse = (body) => ({ status: 422, body });

/** Odmowa zapisu albo null. Ostrzeżenia zatrzymują zapis, dopóki właściciel ich nie potwierdzi. row: wiersz sprzed edycji. */
async function findCatalogRefusal(client, id, record, acceptWarnings, row = null) {
    const before = row && buildRecord({}, row);
    const isChanged = (key) => !before || JSON.stringify(record[key]) !== JSON.stringify(before[key]);
    const others = await loadOthers(client, id);
    const nameError = isChanged('name') && findNameError(record, others);
    if (nameError) return refuse({ errors: [nameError] });
    const progression = PROGRESSION_FIELDS.some(isChanged) ? checkProgression(id, record, others) : { errors: [], warnings: [] };
    if (progression.errors.length > 0) return refuse({ errors: progression.errors });
    const warnings = [...(CLINICAL_FIELDS.some(isChanged) ? findClinicalWarnings(record) : []), ...progression.warnings];
    return warnings.length > 0 && acceptWarnings !== true ? refuse({ warnings }) : null;
}

async function createExercise({ client }, { exercise, acceptWarnings }) {
    const record = buildRecord(exercise);
    const errors = findRecordErrors(record, { isAnimationChanged: true });
    if (errors.length > 0) return refuse({ errors });

    const id = await findFreeId(client, record.name);
    const refusal = await findCatalogRefusal(client, id, record, acceptWarnings);
    if (refusal) return refusal;

    // jsonb_populate_record dopasowuje typy kolumn (text[] albo jsonb), więc nie trzeba ich tu znać.
    const columns = ['id', ...COLUMNS, 'intended_pain_response'];
    await client.query(
        `INSERT INTO exercises (${columns.join(', ')}, created_at, updated_at)
         SELECT ${columns.map((column) => `r.${column}`).join(', ')}, now(), now() FROM jsonb_populate_record(NULL::exercises, $1::jsonb) r`,
        [JSON.stringify({ ...record, id, intended_pain_response: 'painfree' })]
    );
    return { status: 201, body: { id } };
}

async function updateExercise({ client, userId, settings }, { id, version, exercise, acceptWarnings }) {
    const row = await loadRow(client, id, { isLocked: true });
    if (!row) return NOT_FOUND;
    if (row.version !== (version ?? null)) return CONFLICT;

    const record = buildRecord(exercise, row);
    // Formularz wysyła animację tylko wtedy, gdy ją zmieniono.
    const errors = findRecordErrors(record, { isAnimationChanged: Object.hasOwn(exercise, 'animation_svg') });
    if (errors.length > 0) return refuse({ errors });
    const refusal = await findCatalogRefusal(client, id, record, acceptWarnings, row);
    if (refusal) return refusal;

    await client.query(
        `UPDATE exercises e SET (${COLUMNS.join(', ')}) = (SELECT ${COLUMNS.map((column) => `r.${column}`).join(', ')} FROM jsonb_populate_record(NULL::exercises, $1::jsonb) r), updated_at = now()
         WHERE e.id = $2`,
        [JSON.stringify(record), id]
    );

    const saved = await loadRow(client, id);
    const clinicalState = await loadClinicalState(client, userId, settings);
    const limits = await loadAllLimits(client, userId);
    const experience = clinicalState.userData.exercise_experience;
    // Zamiennik tylko wtedy, gdy to ta zmiana wykluczyła ćwiczenie; poprawka opisu nie może go wyrzucić z planu.
    const isNowExcluded = isClinicallyAllowed(row, clinicalState) && !isClinicallyAllowed(saved, clinicalState);
    const isPlanChanged = isNowExcluded
        ? replaceInPlan(settings.dynamicPlanData, id, await findSubstitutes(client, clinicalState, saved), clinicalState, limits)
        : refreshInPlan(settings.dynamicPlanData, normalizeExerciseRow(row, experience), normalizeExerciseRow(saved, experience), clinicalState, limits[id]);
    return { body: { id, limits, isRemovedFromPlan: isNowExcluded && isPlanChanged }, isPlanChanged };
}

async function deleteExercise({ client, userId, settings }, { id, name, version }) {
    const row = await loadRow(client, id, { isLocked: true });
    if (!row) return NOT_FOUND;
    if (row.version !== (version ?? null)) return CONFLICT;
    if (String(name || '').trim() !== row.name.trim()) return { status: 400, body: { error: 'Wpisana nazwa nie zgadza się z nazwą ćwiczenia.' } };

    const clinicalState = await loadClinicalState(client, userId, settings);
    const substitutes = await findSubstitutes(client, clinicalState, row);
    const isPlanChanged = replaceInPlan(settings.dynamicPlanData, id, substitutes, clinicalState, await loadAllLimits(client, userId));

    for (const sql of DELETE_DEPENDENTS) await client.query(sql, [id]);
    await client.query('DELETE FROM exercises WHERE id = $1', [id]);
    return { body: { id, limits: await loadAllLimits(client, userId) }, isPlanChanged };
}

async function readExercise({ client, userId, settings }, { id }) {
    const row = await loadRow(client, id);
    if (!row) return NOT_FOUND;
    const sessions = await client.query(
        `SELECT count(*)::int AS count FROM training_sessions WHERE user_id = $1 AND session_data->'sessionLog' @> $2::jsonb`,
        [userId, JSON.stringify([{ exerciseId: id }])]
    );
    const exercise = Object.fromEntries(COLUMNS.map((column) => [column, row[column] ?? null]));
    return { body: { id, version: row.version, exercise, planDays: countPlanDays(settings.dynamicPlanData, id), sessionCount: sessions.rows[0]?.count || 0 } };
}

const ACTIONS = { GET: readExercise, POST: createExercise, PUT: updateExercise, DELETE: deleteExercise };
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function readRequest(event) {
    if (event.httpMethod === 'GET') return { id: event.queryStringParameters?.id };
    try { return JSON.parse(event.body); } catch (_) { return null; }
}

function describeDatabaseError(error) {
    if (error.code === FOREIGN_KEY_VIOLATION) return `Nie usunięto: ćwiczenia używa jeszcze tabela ${error.table || '(nieznana)'}.`;
    if (error.code === UNIQUE_VIOLATION) return 'Takie ćwiczenie właśnie powstało. Zapisz ponownie.';
    return null;
}

exports.handler = async (event) => {
    if (!Object.hasOwn(ACTIONS, event.httpMethod)) return { statusCode: 405, body: 'Method Not Allowed' };

    let userId;
    try {
        // Nagłówek x-dev-user-id nie wystarcza: liczy się wyłącznie zweryfikowany token Auth0.
        userId = await getUserIdFromEvent(event, { allowDevHeader: false });
    } catch (_) {
        return respond(401, { error: 'Unauthorized' });
    }
    if (!isOwner(userId)) return respond(403, { error: 'Bazę ćwiczeń może zmieniać tylko właściciel aplikacji.' });

    const request = readRequest(event);
    const needsId = event.httpMethod !== 'POST';
    const needsExercise = ['POST', 'PUT'].includes(event.httpMethod);
    if (!isObject(request) || (needsId && (typeof request.id !== 'string' || !request.id)) || (needsExercise && !isObject(request.exercise))) {
        return respond(400, { error: 'Invalid request' });
    }

    try {
        return await runWithSettings(event, (context) => ACTIONS[event.httpMethod](context, request), { userId });
    } catch (error) {
        console.error('Manage Exercise Error:', error);
        const message = describeDatabaseError(error);
        return message ? respond(409, { error: message }) : respond(500, { error: 'Server error' });
    }
};
