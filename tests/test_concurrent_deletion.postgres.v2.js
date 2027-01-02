'use strict';

// Usunięcie ćwiczenia równocześnie z zapisami innego użytkownika, na prawdziwym PostgreSQL (zaślepka nie zna blokad).
// Uruchomienie: TEST_POSTGRES_URL=postgres://postgres@localhost:5432/exerciseapp_test npm test
// Test kasuje schemat public, dlatego działa wyłącznie na lokalnej bazie o tej nazwie.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const URL_TO_TEST = process.env.TEST_POSTGRES_URL;
const TEST_DATABASE = 'exerciseapp_test';
// Parametry adresu (np. ?host=) mogłyby przekierować połączenie gdzie indziej.
function isDedicatedDatabase(address) {
    const { hostname, pathname, search } = new URL(address);
    return ['localhost', '127.0.0.1'].includes(hostname) && pathname === `/${TEST_DATABASE}` && !search;
}
const ROOT = path.join(__dirname, '..');
const EXERCISE = 'plankForearm';
const OWNER = 'owner';
const GUEST = 'guest';
const SETTINGS = JSON.stringify({ wizardData: { equipment_available: ['mat', 'Exercise mat', 'Mata'] } });
const WAIT_MS = 400;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Klucze obce jak w produkcyjnej bazie: limity, oceny i zamiany ich nie mają.
const SCHEMA = `
    DROP SCHEMA public CASCADE; CREATE SCHEMA public;
    CREATE TABLE exercises (id varchar(255) PRIMARY KEY, name text, description text, category_id text, difficulty_level int, max_recommended_duration int,
        max_recommended_reps int, equipment text[], is_unilateral boolean, primary_plane text, position text, knee_load_level text, spine_load_level text,
        shoulder_load_level text, impact_level text, is_foot_loading boolean, overhead_required boolean, spine_motion_profile text, knee_flexion_max_deg int,
        tolerance_tags text[], goal_tags text[], pain_relief_zones text[], default_tempo text, metabolic_intensity int, conditioning_style text,
        next_progression_id varchar(255) REFERENCES exercises(id) ON DELETE SET NULL, updated_at timestamptz DEFAULT now());
    CREATE TABLE user_settings (user_id varchar(255) PRIMARY KEY, settings jsonb);
    CREATE TABLE training_sessions (session_id bigserial PRIMARY KEY, user_id varchar(255), plan_id text, started_at timestamptz, completed_at timestamptz, session_data jsonb);
    CREATE TABLE user_exercise_preferences (user_id varchar(255), exercise_id varchar(255), affinity_score int, difficulty_rating int, updated_at timestamptz, PRIMARY KEY (user_id, exercise_id));
    CREATE TABLE user_plan_overrides (user_id varchar(255), original_exercise_id varchar(255), replacement_exercise_id varchar(255), adjustment_type text, reason text, updated_at timestamptz, PRIMARY KEY (user_id, original_exercise_id));
    CREATE TABLE user_exercise_stats (user_id varchar(255), exercise_id varchar(255) REFERENCES exercises(id) ON DELETE CASCADE, avg_seconds_per_rep numeric, sample_size int, last_calculated_at timestamptz, PRIMARY KEY (user_id, exercise_id));
    CREATE TABLE user_exercise_blacklist (user_id varchar(255), exercise_id varchar(255) REFERENCES exercises(id) ON DELETE CASCADE, preferred_replacement_id varchar(255) REFERENCES exercises(id), PRIMARY KEY (user_id, exercise_id));
`;
const ORPHANS = `
    SELECT 'limity' AS source FROM user_exercise_limit_events t WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.id = t.exercise_id)
    UNION ALL SELECT 'oceny' FROM user_exercise_preferences t WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.id = t.exercise_id)
    UNION ALL SELECT 'zamiany' FROM user_plan_overrides t WHERE (SELECT count(*) FROM exercises e WHERE e.id IN (t.original_exercise_id, t.replacement_exercise_id)) < 2
`;

test('tests that drop a schema accept only the dedicated local database', () => {
    assert.ok(isDedicatedDatabase('postgres://postgres@localhost:5432/exerciseapp_test'));
    for (const address of ['localhost:5432/postgres', 'localhost:5432/', 'localhost/exerciseapp', 'db.neon.tech/exerciseapp_test', 'localhost/exerciseapp_test?host=db.neon.tech']) {
        assert.ok(!isDedicatedDatabase(`postgres://postgres@${address}`), address);
    }
});

test('deleting an exercise during other writes, on PostgreSQL', { skip: !URL_TO_TEST && 'brak TEST_POSTGRES_URL' }, async (t) => {
    assert.ok(isDedicatedDatabase(URL_TO_TEST), `TEST_POSTGRES_URL musi wskazywać lokalną bazę ${TEST_DATABASE}`);
    const { Pool } = require('pg');
    const exercises = require('./fixtures/exercises.json');
    const pool = new Pool({ connectionString: URL_TO_TEST });
    // Zatrzymuje pierwsze zapytanie pasujące do wzorca, aż test je zwolni.
    let gate = null;
    const connect = async () => {
        const client = await pool.connect();
        return {
            query: async (sql, params) => {
                if (gate && !gate.isUsed && gate.pattern.test(sql)) {
                    gate.isUsed = true;
                    gate.reached();
                    await gate.opened;
                }
                return client.query(sql, params);
            },
            release: () => client.release()
        };
    };
    const closeGate = (pattern) => {
        const closed = { pattern, isUsed: false };
        closed.isReached = new Promise((resolve) => { closed.reached = resolve; });
        closed.opened = new Promise((resolve) => { closed.open = resolve; });
        gate = closed;
        return closed;
    };

    const originalLoad = Module._load;
    Module._load = function load(request, ...rest) {
        if (request.includes('_auth-helper')) return { pool: { connect }, getUserIdFromEvent: async (event) => event.user };
        return originalLoad.call(this, request, ...rest);
    };
    process.env.GARMIN_OWNER_USER_ID = OWNER;
    const call = async (name, user, body, httpMethod = 'POST', queryStringParameters = {}) => {
        const response = await require(path.join(ROOT, 'netlify/functions', `${name}.js`)).handler({ httpMethod, user, queryStringParameters, headers: {}, body: JSON.stringify(body) });
        return { status: response.statusCode, body: JSON.parse(response.body) };
    };
    t.after(async () => { Module._load = originalLoad; await pool.end(); });

    const predecessor = exercises.find((ex) => ex.next_progression_id);
    const startedAt = '2026-12-30T10:00:00.000Z';
    const sessionLog = [{ exerciseId: EXERCISE, name: 'Plank', status: 'completed', currentSet: 1, totalSets: 1, reps_or_time: '30 s', duration: 30, rating: 'hard' }];
    const paceLog = [{ ...sessionLog[0], reps_or_time: '10', rating: undefined }];
    const setUp = async () => {
        gate = null;
        await pool.query(SCHEMA);
        await pool.query(fs.readFileSync(path.join(ROOT, 'db/2026-12-limity-a-tabela.sql'), 'utf8'));
        const columns = (await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'exercises' AND column_name <> 'updated_at'`)).rows.map((row) => row.column_name).join(', ');
        await pool.query(`INSERT INTO exercises (${columns}) SELECT ${columns} FROM jsonb_populate_recordset(NULL::exercises, $1::jsonb)`, [JSON.stringify(exercises)]);
        await pool.query(`INSERT INTO user_settings VALUES ($1, $3), ($2, $3)`, [OWNER, GUEST, SETTINGS]);
        await pool.query('INSERT INTO training_sessions (session_id, user_id, started_at, completed_at, session_data) VALUES (1000, $1, $2, $2, $3)', [GUEST, startedAt, JSON.stringify({ sessionLog })]);
        for (const id of [2000, 2001]) {
            await pool.query('INSERT INTO training_sessions (session_id, user_id, started_at, completed_at, session_data) VALUES ($1, $2, $3, $3, $4)', [id, GUEST, startedAt, JSON.stringify({ sessionLog: paceLog })]);
        }
        // Zapisane wcześniej wiersze: usuwanie musi na nie czekać tak samo jak na nowe.
        await pool.query('INSERT INTO user_exercise_preferences VALUES ($1, $2, 0, 0, now())', [GUEST, EXERCISE]);
        await pool.query(`INSERT INTO user_exercise_limit_events (user_id, exercise_id, session_id, kind, unit, sets, set_value, total_value) VALUES ($1, $2, '1000', 'hard', 'sec', 1, 20, 20)`, [GUEST, EXERCISE]);
    };
    const remove = async (id) => {
        const { rows: [row] } = await pool.query('SELECT name, updated_at::text AS version FROM exercises WHERE id = $1', [id]);
        return call('manage-exercise', OWNER, { id, ...row }, 'DELETE');
    };
    const isSettled = (promise) => Promise.race([promise.then(() => true), wait(WAIT_MS).then(() => false)]);
    const now = new Date().toISOString();

    const training = (log) => ({
        planId: 'p', startedAt: new Date(Date.now() - 3600000).toISOString(), completedAt: now, sessionLog: log,
        feedback: { type: 'pain_monitoring', schema_version: 1, during: { max_nprs: 1 } }
    });
    const WRITES = {
        'zapis treningu': () => call('save-session', GUEST, {
            ...training(sessionLog),
            exerciseRatings: [{ exerciseId: EXERCISE, action: 'like' }], exerciseDifficultyRatings: [{ exerciseId: EXERCISE, difficultyRating: 1 }]
        }),
        'zmiana oceny w historii': () => call('update-exercise-log', GUEST, { sessionId: 1000, exerciseId: EXERCISE, rating: 'hard' }),
        'ręczny limit': () => call('exercise-limits', GUEST, { exerciseId: EXERCISE, action: 'set_ceiling', unit: 'sec', set: 20, total: 40 }),
        'ocena w Atlasie': () => call('update-preference', GUEST, { exerciseId: EXERCISE, action: 'like' })
    };
    const FIRST_WRITE = /^\s*(INSERT INTO|DELETE FROM) user_exercise_(limit_events|preferences)/;

    for (const [name, write] of Object.entries(WRITES)) {
        await t.test(`${name}: usunięcie czeka na zapis w toku i sprząta także jego wiersze`, async () => {
            await setUp();
            const paused = closeGate(FIRST_WRITE);
            const writing = write();
            await paused.isReached;
            const removing = remove(EXERCISE);
            const wasSettled = await isSettled(removing);
            paused.open();
            const [written, removed] = await Promise.all([writing, removing]);
            assert.equal(wasSettled, false, 'usunięcie nie zaczekało');
            assert.ok(written.status < 300, JSON.stringify(written));
            assert.equal(removed.status, 200, JSON.stringify(removed));
            assert.deepEqual((await pool.query(ORPHANS)).rows, []);
        });

        await t.test(`${name}: zapis czeka na usunięcie w toku i pomija ćwiczenie`, async () => {
            await setUp();
            const paused = closeGate(/^DELETE FROM exercises /);
            const removing = remove(EXERCISE);
            await paused.isReached;
            const writing = write();
            const wasSettled = await isSettled(writing);
            paused.open();
            const [written, removed] = await Promise.all([writing, removing]);
            assert.equal(wasSettled, false, 'zapis nie zaczekał');
            assert.ok(written.status < 300 || written.status === 404, JSON.stringify(written));
            if (name === 'zapis treningu') assert.equal(written.status, 201);
            assert.equal(removed.status, 200, JSON.stringify(removed));
            assert.deepEqual((await pool.query(ORPHANS)).rows, []);
        });
    }

    const PACE_WRITES = {
        'tempo po zapisie treningu': () => call('save-session', GUEST, training(paceLog)),
        'tempo po usunięciu treningu': () => call('delete-session', GUEST, null, 'DELETE', { sessionId: 2001 }),
        'przeliczenie tempa': () => call('recalculate-stats', GUEST, {})
    };
    const countStats = async () => (await pool.query('SELECT 1 FROM user_exercise_stats WHERE user_id = $1 AND exercise_id = $2', [GUEST, EXERCISE])).rowCount;
    for (const [name, write] of Object.entries(PACE_WRITES)) {
        await t.test(`${name}: odpowiedź i usunięcie ćwiczenia czekają na zapis tempa`, async () => {
            await setUp();
            const paused = closeGate(/^INSERT INTO user_exercise_stats/);
            const writing = write();
            await paused.isReached;
            const removing = remove(EXERCISE);
            const wasSettled = [await isSettled(removing), await isSettled(writing)];
            paused.open();
            const [written, removed] = await Promise.all([writing, removing]);
            assert.deepEqual(wasSettled, [false, false]);
            assert.ok(written.status < 300, JSON.stringify(written));
            assert.equal(removed.status, 200, JSON.stringify(removed));
            assert.equal(await countStats(), 0);
        });

        await t.test(`${name}: działa także po równoczesnym usunięciu ćwiczenia`, async () => {
            await setUp();
            const paused = closeGate(/^DELETE FROM exercises /);
            const removing = remove(EXERCISE);
            await paused.isReached;
            const writing = write();
            const wasSettled = await isSettled(writing);
            paused.open();
            const [written, removed] = await Promise.all([writing, removing]);
            assert.equal(wasSettled, false, 'zapis nie zaczekał');
            assert.ok(written.status < 300, JSON.stringify(written));
            assert.equal(removed.status, 200, JSON.stringify(removed));
            assert.equal(await countStats(), 0);
        });
    }

    await t.test('tempo jest zapisane, zanim przyjdzie odpowiedź, a jego błąd nie cofa usunięcia treningu', async () => {
        await setUp();
        assert.equal((await PACE_WRITES['tempo po usunięciu treningu']()).status, 200);
        assert.equal(await countStats(), 1);

        await setUp();
        await pool.query('ALTER TABLE user_exercise_stats ADD CHECK (sample_size < 0)');
        assert.equal((await PACE_WRITES['tempo po usunięciu treningu']()).status, 200);
        assert.equal((await pool.query('SELECT 1 FROM training_sessions WHERE session_id = 2001')).rowCount, 0);
        // Połączenie wróciło do puli bez niedokończonej transakcji.
        assert.equal((await pool.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND state LIKE 'idle in transaction%'`)).rowCount, 0);
    });

    await t.test('zamiana na łatwiejszy wariant, który właśnie jest usuwany', async () => {
        await setUp();
        const harder = predecessor.next_progression_id;
        await pool.query(`UPDATE exercises SET next_progression_id = NULL WHERE next_progression_id = $1 AND id <> $2`, [harder, predecessor.id]);
        for (const day of ['01', '02']) {
            await pool.query(`INSERT INTO user_exercise_limit_events (user_id, exercise_id, session_id, kind, unit, sets, set_value, total_value, created_at) VALUES ($1, $2, $3, 'hard', 'reps', 2, 8, 16, $4)`, [GUEST, harder, day, `2026-12-${day}`]);
        }
        const paused = closeGate(/INSERT INTO user_plan_overrides/);
        const writing = call('adaptation-decision', GUEST, { exerciseId: harder, type: 'devolution', sessionId: '02', unit: 'reps', accept: true });
        const first = await Promise.race([paused.isReached.then(() => null), writing]);
        assert.equal(first, null, JSON.stringify(first));
        const removing = remove(predecessor.id);
        const wasSettled = await isSettled(removing);
        paused.open();
        const [written, removed] = await Promise.all([writing, removing]);
        assert.equal(wasSettled, false, 'usunięcie nie zaczekało');
        assert.deepEqual([written.status, removed.status], [200, 200]);
        assert.deepEqual((await pool.query(ORPHANS)).rows, []);
    });

    await t.test('kopia pokazuje jeden moment także przy równoczesnym zapisie', async () => {
        await setUp();
        const script = fs.readFileSync(path.join(ROOT, 'db/2027-01-kopia-przed-usuwaniem.sql'), 'utf8');
        const slowed = script.replace('    END LOOP;', `        PERFORM pg_sleep(0.15);\n    END LOOP;`);
        assert.notEqual(slowed, script);
        const copying = pool.query(slowed);
        await wait(250);
        // Ta sama transakcja zapisuje dwie tabele; kopia pierwszej z nich już powstała, drugiej jeszcze nie.
        await pool.query(`BEGIN; INSERT INTO exercises (id, name) VALUES ('noweCwiczenie', 'Nowe');
            INSERT INTO user_exercise_blacklist VALUES ('${GUEST}', 'noweCwiczenie', NULL); COMMIT;`);
        const schema = (await copying).at(-1).rows[0].kopia;
        const copied = async (table, column) => (await pool.query(`SELECT 1 FROM ${schema}.${table} WHERE ${column} = 'noweCwiczenie'`)).rowCount;
        assert.deepEqual([await copied('exercises', 'id'), await copied('user_exercise_blacklist', 'exercise_id')], [0, 0]);
        await pool.query(`DROP SCHEMA ${schema} CASCADE`);

        const withoutIsolation = script.replace(/^SET TRANSACTION.*$/m, '');
        const client = await pool.connect();
        await assert.rejects(client.query(withoutIsolation), /nie byłaby spójna/);
        await client.query('ROLLBACK');
        client.release();
    });
});
