'use strict';

// Uruchamia prawdziwe handlery na bazie 235 ćwiczeń; logowanie i Postgres są zaślepione.
const Module = require('node:module');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
// EXERCISES_FIXTURE: pełna ścieżka do innego zestawu ćwiczeń, np. bazy po skryptach z katalogu db/.
const EXERCISES = require(process.env.EXERCISES_FIXTURE || './fixtures/exercises.json');
const byId = Object.fromEntries(EXERCISES.map((ex) => [ex.id, ex]));

// Zalogowany użytkownik; puste userId oznacza brak ważnego tokenu.
const auth = { userId: 'test-user', options: undefined };
const db = { exercises: EXERCISES, settings: undefined, sessions: [], overrides: [], limitEvents: [], blacklist: [], writes: [] };
const EVENT_COLUMNS = ['user_id', 'exercise_id', 'session_id', 'kind', 'unit', 'sets', 'set_value', 'total_value', 'phase', 'created_at'];
const has = (list, id) => list.map(String).includes(String(id));

function resetDb({ exercises = EXERCISES, settings, sessions = [], overrides = [], limitEvents = [], blacklist = [] } = {}) {
    db.exercises = exercises;
    db.settings = settings;
    db.sessions = sessions;
    db.overrides = overrides;
    db.limitEvents = limitEvents;
    db.blacklist = blacklist;
    db.writes = [];
    db.deleteError = null;
    db.beforeWrite = null; // zdarzenie z innego urządzenia tuż przed transakcją
}

const newestFirst = () => [...db.sessions].sort((a, b) => new Date(b.completed_at) - new Date(a.completed_at));

const client = {
    release() {},
    async query(sql, params = []) {
        const q = String(sql).replace(/\s+/g, ' ').trim();
        if (q === 'BEGIN' && db.beforeWrite) { db.beforeWrite(); db.beforeWrite = null; }
        if (/^(INSERT|UPDATE|DELETE)/.test(q)) db.writes.push({ q, params });

        if (q.startsWith('INSERT INTO user_settings') || q.startsWith('UPDATE user_settings')) {
            const json = params.find((p) => typeof p === 'string' && p.startsWith('{'));
            if (json) db.settings = JSON.parse(json);
            return { rows: [], rowCount: 1 };
        }
        if (q.startsWith('INSERT INTO training_sessions')) {
            const session = {
                session_id: db.sessions.length + 1,
                started_at: params[2],
                completed_at: params[3],
                session_data: JSON.parse(params[4])
            };
            db.sessions.push(session);
            return { rows: [{ session_id: session.session_id }], rowCount: 1 };
        }
        if (q.startsWith('DELETE FROM training_sessions')) {
            db.sessions = db.sessions.filter((s) => String(s.session_id) !== String(params[0]));
            return { rows: [], rowCount: 1 };
        }
        if (q.startsWith('INSERT INTO user_exercise_limit_events')) {
            const row = Object.fromEntries(EVENT_COLUMNS.map((column, i) => [column, params[i]]));
            db.limitEvents.push({ ...row, event_id: db.limitEvents.length + 1 });
            return { rows: [], rowCount: 1 };
        }
        if (q.startsWith('DELETE FROM user_exercise_limit_events')) {
            const isRemoved = (e) => String(e.session_id) === String(params[1]) && (params.length < 3 || String(e.exercise_id) === String(params[2]));
            const rows = db.limitEvents.filter(isRemoved);
            db.limitEvents = db.limitEvents.filter((e) => !isRemoved(e));
            return { rows, rowCount: rows.length };
        }
        if (q.includes('FROM user_exercise_limit_events')) {
            return { rows: db.limitEvents.filter((e) => !params[1] || has(params[1], e.exercise_id)).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)) };
        }
        if (q.startsWith('INSERT INTO user_plan_overrides')) {
            db.overrides = db.overrides.filter((o) => o.original_exercise_id !== params[1]);
            db.overrides.push({ original_exercise_id: params[1], replacement_exercise_id: params[2], adjustment_type: params[3], updated_at: new Date().toISOString() });
            return { rows: [], rowCount: 1 };
        }
        if (q.startsWith('DELETE FROM user_plan_overrides')) {
            db.overrides = db.overrides.filter((o) => o.original_exercise_id !== params[1]);
            return { rows: [], rowCount: 1 };
        }
        if (q.startsWith('INSERT INTO user_exercise_blacklist')) {
            db.blacklist.push(params[1]);
            return { rows: [], rowCount: 1 };
        }
        if (q.includes('FROM user_exercise_blacklist')) return { rows: db.blacklist.map((id) => ({ exercise_id: id })) };
        if (q.includes('AND started_at = $2')) return { rows: db.sessions.filter((s) => s.started_at === params[1]) };
        if (q.includes('MAX(completed_at)')) return { rows: [{ last_done_at: newestFirst()[0]?.completed_at || null }] };
        if (q.startsWith('UPDATE training_sessions')) {
            const row = db.sessions.find((s) => String(s.session_id) === String(params[1]));
            if (row) row.session_data = JSON.parse(params[0]);
            return { rows: [], rowCount: row ? 1 : 0 };
        }
        if (q.startsWith('INSERT INTO exercises')) {
            db.exercises = [...db.exercises, { ...JSON.parse(params[0]), updated_at: 'v1' }];
            return { rows: [], rowCount: 1 };
        }
        if (q.startsWith('UPDATE exercises e SET')) {
            db.exercises = db.exercises.map((ex) => (ex.id === params[1] ? { ...ex, ...JSON.parse(params[0]), updated_at: `${ex.updated_at}+` } : ex));
            return { rows: [], rowCount: 1 };
        }
        if (q.startsWith('UPDATE exercises SET next_progression_id = NULL')) {
            db.exercises = db.exercises.map((ex) => (ex.next_progression_id === params[0] ? { ...ex, next_progression_id: null } : ex));
            return { rows: [], rowCount: 1 };
        }
        if (q.startsWith('DELETE FROM exercises')) {
            if (db.deleteError) throw db.deleteError;
            db.exercises = db.exercises.filter((ex) => ex.id !== params[0]);
            return { rows: [], rowCount: 1 };
        }
        if (q.includes("session_data->'sessionLog' @>") && !q.includes('MAX(')) {
            const [{ exerciseId }] = JSON.parse(params.at(-1));
            const count = db.sessions.filter((s) => (s.session_data.sessionLog || []).some((log) => log.exerciseId === exerciseId)).length;
            return { rows: count > 0 || q.includes('count(*)') ? [{ count }] : [] };
        }
        if (/FROM exercises;?$/.test(q)) return { rows: db.exercises };
        if (q.includes('FROM exercises WHERE id <>')) return { rows: db.exercises.filter((ex) => ex.id !== params[0]) };
        if (q.includes('FROM exercises WHERE id = ANY')) return { rows: db.exercises.filter((ex) => has(params[0], ex.id)) };
        if (q.includes('FROM exercises WHERE next_progression_id =')) return { rows: db.exercises.filter((ex) => ex.next_progression_id === params[0]) };
        if (q.includes('FROM exercises WHERE category_id =')) return { rows: db.exercises.filter((ex) => ex.category_id === params[0]) };
        if (q.includes('(SELECT next_progression_id')) return { rows: db.exercises.filter((ex) => ex.id === db.exercises.find((source) => source.id === params[0])?.next_progression_id) };
        if (q.includes('FROM exercises WHERE id =')) {
            const ex = db.exercises.find((item) => item.id === params[0]);
            return { rows: ex ? [{ ...ex, version: ex.updated_at ?? null }] : [] };
        }
        if (q.includes("session_data->'feedback' as feedback")) {
            const limit = Number(q.match(/LIMIT (\d+)/)?.[1] || 3);
            return { rows: newestFirst().slice(0, limit).map((s) => ({ feedback: s.session_data.feedback, logs: s.session_data.sessionLog, completed_at: s.completed_at })) };
        }
        if (q.includes("session_data->'sessionLog' as logs")) {
            return { rows: db.sessions.map((s) => ({ logs: s.session_data.sessionLog, completed_at: s.completed_at })) };
        }
        if (q.includes('FROM training_sessions') && q.includes('session_id = $1')) {
            const row = db.sessions.find((s) => String(s.session_id) === String(params[0]));
            return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
        }
        if (q.includes('FROM training_sessions')) return { rows: newestFirst(), rowCount: db.sessions.length };
        if (q.includes('FROM user_plan_overrides')) return { rows: db.overrides, rowCount: db.overrides.length };
        if (q.startsWith('SELECT 1 FROM user_settings')) return { rows: [], rowCount: db.settings === undefined ? 0 : 1 };
        if (q.startsWith('SELECT settings FROM user_settings')) {
            return db.settings === undefined ? { rows: [], rowCount: 0 } : { rows: [{ settings: db.settings }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
    }
};

const originalLoad = Module._load;
Module._load = function load(request, ...rest) {
    if (request.includes('_auth-helper')) {
        const getUserIdFromEvent = async (_event, options) => {
            auth.options = options;
            if (!auth.userId) throw new Error('Unauthorized');
            return auth.userId;
        };
        return { pool: { connect: async () => client }, getUserIdFromEvent };
    }
    if (request === '@neondatabase/serverless') {
        class Pool {
            async connect() { return client; }
            async end() {}
            on() {}
        }
        return { Pool, neonConfig: {} };
    }
    return originalLoad.call(this, request, ...rest);
};
process.env.NETLIFY_DATABASE_URL = process.env.NETLIFY_DATABASE_URL || 'postgres://mock';

for (const level of ['log', 'warn', 'info']) console[level] = () => {};

const app = (rel) => require(path.join(ROOT, rel));
const fn = (name) => app(`netlify/functions/${name}`);

async function call(name, body, method = 'POST', query = {}) {
    const res = await fn(name).handler({ httpMethod: method, headers: { authorization: 'Bearer test' }, queryStringParameters: query, body: JSON.stringify(body) });
    let parsed = null;
    try { parsed = res.body ? JSON.parse(res.body) : null; } catch (_) { parsed = res.body; }
    return { status: res.statusCode, body: parsed, settings: db.settings };
}

const NO_EXERTIONAL_SYMPTOMS = Object.fromEntries([
    'cvd', 'metabolic', 'renal', 'chest_pain_exertional', 'syncope_exertional',
    'dyspnea_disproportionate', 'recent_cardiac_event', 'uncontrolled_hypertension'
].map((field) => [field, false]));

const ALL_EQUIPMENT = [...new Set(EXERCISES.flatMap((ex) => ex.equipment || []))];

// Kompletne wypełnienie nowego kreatora: dorosła osoba z umiarkowanym bólem pleców, bez przeciwwskazań.
function wizard(overrides = {}) {
    return {
        screening_version: 2,
        health_data_consent: { version: 1, accepted_at: '2026-12-01T10:00:00.000Z' },
        age_group: 'age_40_64',
        health_conditions: ['none'],
        red_flags: ['none'],
        exercise_medical_clearance: { ...NO_EXERTIONAL_SYMPTOMS, none: true },
        clinician_clearance: false,
        current_activity_status: 'regular_moderate',
        pain_locations: ['low_back'],
        focus_locations: ['low_back'],
        pain_intensity: 4,
        daily_impact: 4,
        pain_character: ['stiffness'],
        medical_diagnosis: ['none'],
        trigger_movements: [],
        relief_movements: [],
        symptom_onset: 'gradual',
        symptom_duration: 'gt_12_weeks',
        symptom_trend: 'stable',
        physical_restrictions: ['none'],
        work_type: 'sedentary',
        hobby: ['none'],
        equipment_available: ALL_EQUIPMENT,
        exercise_experience: 'regular',
        schedule_pattern: [0, 1, 2, 3, 4, 5, 6],
        target_session_duration_min: 30,
        session_component_weights: ['mobility', 'stability'],
        primary_goal: 'pain_relief',
        secondary_goals: [],
        ...overrides
    };
}

const planExercises = (plan) => plan.days.flatMap((day) => ['warmup', 'main', 'cooldown']
    .flatMap((section) => (day[section] || []).map((ex) => ({ ...ex, section }))));

module.exports = { auth, NO_EXERTIONAL_SYMPTOMS, wizard, planExercises, EXERCISES, byId, db, resetDb, app, fn, call };
