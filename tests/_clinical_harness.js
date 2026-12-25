'use strict';

// Uruchamia prawdziwe handlery na bazie 200 ćwiczeń; logowanie i Postgres są zaślepione.
const Module = require('node:module');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
// EXERCISES_FIXTURE: pełna ścieżka do innego zestawu ćwiczeń, np. bazy po skryptach z katalogu db/.
const EXERCISES = require(process.env.EXERCISES_FIXTURE || './fixtures/exercises.json');
const byId = Object.fromEntries(EXERCISES.map((ex) => [ex.id, ex]));

const db = { settings: undefined, sessions: [], overrides: [], writes: [] };

function resetDb({ settings, sessions = [], overrides = [] } = {}) {
    db.settings = settings;
    db.sessions = sessions;
    db.overrides = overrides;
    db.writes = [];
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
            db.sessions.push({
                session_id: db.sessions.length + 1,
                completed_at: params[3],
                session_data: JSON.parse(params[4])
            });
            return { rows: [], rowCount: 1 };
        }
        if (q.startsWith('UPDATE training_sessions')) {
            const row = db.sessions.find((s) => String(s.session_id) === String(params[1]));
            if (row) row.session_data = JSON.parse(params[0]);
            return { rows: [], rowCount: row ? 1 : 0 };
        }
        if (/FROM exercises;?$/.test(q)) return { rows: EXERCISES };
        if (q.includes('FROM exercises WHERE id =')) {
            const ex = byId[params[0]];
            return { rows: ex ? [ex] : [] };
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
        return { pool: { connect: async () => client }, getUserIdFromEvent: async () => 'test-user' };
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

async function call(name, body, method = 'POST') {
    const res = await fn(name).handler({ httpMethod: method, headers: { authorization: 'Bearer test' }, queryStringParameters: {}, body: JSON.stringify(body) });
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

module.exports = { NO_EXERTIONAL_SYMPTOMS, wizard, planExercises, EXERCISES, byId, db, resetDb, app, fn, call };
