'use strict';

// Uruchamia prawdziwe handlery na bazie 200 ćwiczeń; logowanie i Postgres są zaślepione.
const Module = require('node:module');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const EXERCISES = require('./fixtures/exercises.json');
const byId = Object.fromEntries(EXERCISES.map((ex) => [ex.id, ex]));

const db = { settings: undefined, sessions: [], overrides: [], writes: [] };

function resetDb({ settings, sessions = [], overrides = [] } = {}) {
    db.settings = settings;
    db.sessions = sessions;
    db.overrides = overrides;
    db.writes = [];
}

const newestFirst = () => [...db.sessions].sort((a, b) => new Date(b.completed_at) - new Date(a.completed_at));

const client = {
    release() {},
    async query(sql, params = []) {
        const q = String(sql).replace(/\s+/g, ' ').trim();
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
        if (/FROM exercises$/.test(q)) return { rows: EXERCISES };
        if (q.includes('FROM exercises WHERE id =')) {
            const ex = byId[params[0]];
            return { rows: ex ? [ex] : [] };
        }
        if (q.includes("session_data->'sessionLog' as logs")) {
            return { rows: db.sessions.map((s) => ({ logs: s.session_data.sessionLog, completed_at: s.completed_at })) };
        }
        if (q.includes("session_data->'feedback' as feedback")) {
            return { rows: newestFirst().slice(0, 3).map((s) => ({ feedback: s.session_data.feedback, completed_at: s.completed_at })) };
        }
        if (q.includes('FROM training_sessions') && q.includes('session_id = $1')) {
            const row = db.sessions.find((s) => String(s.session_id) === String(params[0]));
            return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
        }
        if (q.includes('FROM training_sessions')) return { rows: newestFirst(), rowCount: db.sessions.length };
        if (q.includes('FROM user_plan_overrides')) return { rows: db.overrides, rowCount: db.overrides.length };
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
    const res = await fn(name).handler({ httpMethod: method, headers: {}, queryStringParameters: {}, body: JSON.stringify(body) });
    let parsed = null;
    try { parsed = res.body ? JSON.parse(res.body) : null; } catch (_) { parsed = res.body; }
    return { status: res.statusCode, body: parsed, settings: db.settings };
}

module.exports = { EXERCISES, byId, db, resetDb, app, fn, call };
