'use strict';

// Integracja z Garmin. Żadne żądanie nie wychodzi w sieć: fetch i baza są podstawione.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveAppModule } = require('./_test_helpers.v2.js');

process.env.CONTEXT = 'dev';

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const OWNER = 'auth0|owner';
const API_KEY = 'test-secret-key-do-not-leak';
const BASE_URL = 'https://uploader.example';

// --- Podstawiona autoryzacja i baza ---

const authPath = resolveAppModule('_auth-helper.js');
const realAuth = require(authPath);
let currentUser = OWNER;
let db;

function fakeDb(rows, exercises = []) {
    const sessions = new Map(rows.map((row) => [row.session_id, row]));
    let queue = Promise.resolve();
    const log = [];
    return {
        sessions,
        log,
        async connect() {
            let unlock = null;
            const end = () => { if (unlock) unlock(); unlock = null; };
            return {
                release: end,
                async query(sql, params = []) {
                    log.push(sql);
                    if (/^(COMMIT|ROLLBACK)/.test(sql)) { end(); return {}; }
                    if (sql.includes('FOR UPDATE')) {
                        const previous = queue;
                        queue = new Promise((resolve) => { unlock = resolve; });
                        await previous;
                    }
                    if (sql.includes('FROM exercises')) {
                        if (exercises instanceof Error) throw exercises;
                        return { rows: exercises.filter((row) => params[0].includes(row.id)) };
                    }
                    if (sql.trim().startsWith('SELECT')) {
                        const row = sessions.get(params[0]);
                        const found = row && row.user_id === params[1] ? [structuredClone(row)] : [];
                        return { rows: found, rowCount: found.length };
                    }
                    if (sql.trim().startsWith('UPDATE')) {
                        const row = sessions.get(params[1]);
                        if (row && row.user_id === params[2]) row.session_data.garmin = JSON.parse(params[0]);
                    }
                    return { rows: [], rowCount: 0 };
                }
            };
        }
    };
}

require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: {
        pool: { connect: () => db.connect() },
        getUserIdFromEvent: async () => {
            if (!currentUser) throw new Error('Unauthorized');
            return currentUser;
        }
    }
};

const { handler, activityName } = require(resolveAppModule('garmin-upload.js'));
const garminClient = require(resolveAppModule('_garmin-client.js'));
const { buildFitActivity } = require(resolveAppModule('_fit-activity.js'));
const { completedSets, toFitSet, buildDescription } = require(resolveAppModule('_garmin-exercises.js'));

const session = (overrides = {}, data = {}) => ({
    session_id: '42',
    user_id: OWNER,
    started_at: '2026-12-30T17:00:00.000Z',
    completed_at: '2026-12-30T17:40:00.000Z',
    session_data: {
        status: 'completed',
        trainingTitle: 'Trening środa (lżejszy)',
        netDurationSeconds: 2100,
        notes: 'bolał krzyż',
        sessionLog: [{ exerciseId: 'deadBug', name: 'Dead Bug', status: 'completed', reps_or_time: '10', rating: 'hard' }],
        ...data
    },
    ...overrides
});

const reply = (status, body) => ({ status, json: async () => body });
const OK = reply(200, { status: 'ok', details: 'ok' });

// Kolejne odpowiedzi /upload; /health domyślnie działa.
function mockFetch({ health = [], upload = [OK] } = {}) {
    const calls = [];
    const healthQueue = [...health];
    const uploadQueue = [...upload];
    const fetchImpl = async (url, options = {}) => {
        calls.push({ url, options });
        const next = url.endsWith('/health') ? (healthQueue.shift() ?? reply(200, {})) : uploadQueue.shift();
        if (next instanceof Error) throw next;
        assert.ok(next, `nieoczekiwane żądanie: ${url}`);
        return next;
    };
    return { fetchImpl, calls, uploads: () => calls.filter((call) => call.url.endsWith('/upload')) };
}

function setup(t, { rows = [session()], user = OWNER, fetchPlan, env = {}, exercises } = {}) {
    db = fakeDb(rows, exercises);
    currentUser = user;
    const mock = mockFetch(fetchPlan);
    const originalFetch = global.fetch;
    global.fetch = mock.fetchImpl;
    const logs = [];
    for (const level of ['log', 'info', 'warn', 'error']) t.mock.method(console, level, (...args) => logs.push(args.join(' ')));
    Object.assign(process.env, {
        GARMIN_UPLOADER_URL: BASE_URL, GARMIN_UPLOADER_API_KEY: API_KEY, GARMIN_OWNER_USER_ID: OWNER, ...env
    });
    t.after(() => { global.fetch = originalFetch; });
    return { ...mock, logs };
}

const call = async (body = { sessionId: '42' }, method = 'POST') => {
    const response = await handler({ httpMethod: method, headers: {}, body: JSON.stringify(body) });
    return { ...response, data: response.body.startsWith('{') ? JSON.parse(response.body) : null };
};
const storedStatus = () => db.sessions.get('42').session_data.garmin?.status;

// --- Plik aktywności ---

test('plik FIT przechodzi kontrolę oficjalnego dekodera Garmin i zawiera tylko zapisane dane', async () => {
    const { Decoder, Stream } = await import('@garmin/fitsdk');
    const startedAt = new Date('2026-12-30T17:00:00.000Z');
    const file = buildFitActivity({ name: 'Trening środa', startedAt, elapsedSeconds: 2400, timerSeconds: 2100, utcOffsetMinutes: 60 });

    const decoder = new Decoder(Stream.fromByteArray(file));
    assert.equal(decoder.isFIT(), true);
    assert.equal(decoder.checkIntegrity(), true);
    const { messages, errors } = decoder.read();
    assert.deepEqual(errors, []);

    assert.equal(messages.fileIdMesgs[0].type, 'activity');
    assert.equal(messages.sportMesgs[0].name, 'Trening środa');
    const [summary] = messages.sessionMesgs;
    assert.equal(summary.sport, 'training');
    assert.equal(summary.subSport, 'strengthTraining');
    assert.equal(summary.startTime.toISOString(), startedAt.toISOString());
    assert.equal(summary.totalElapsedTime, 2400);
    assert.equal(summary.totalTimerTime, 2100);
    assert.equal(messages.activityMesgs[0].numSessions, 1);
    assert.equal(messages.activityMesgs[0].localTimestamp - (messages.activityMesgs[0].timestamp.getTime() / 1000 - 631065600), 3600);

    for (const record of messages.recordMesgs) assert.deepEqual(Object.keys(record), ['timestamp']);
    const fields = Object.values(messages).flat().flatMap(Object.keys);
    assert.deepEqual(fields.filter((name) => /position|heartRate|calories|distance/i.test(name)), []);
});

test('serie w pliku FIT: powtórzenia, czas i ćwiczenie z zapisu treningu', async () => {
    const { Decoder, Stream } = await import('@garmin/fitsdk');
    const startedAt = new Date('2026-12-30T17:00:00.000Z');
    const sets = completedSets([
        { name: 'Side plank (Lewa)', status: 'completed', reps_or_time: '30 s', duration: 30, endedAt: '2026-12-30T17:05:00.000Z' },
        { name: 'Bodyweight Glute Bridge', status: 'completed', reps_or_time: '12', duration: 45 },
        { name: 'Nieznane ćwiczenie', status: 'completed', reps_or_time: '8' },
        { name: 'Pominięte', status: 'skipped', reps_or_time: '5' },
        { name: 'Przerwa', status: 'completed', isRest: true }
    ]).map((set, i) => toFitSet(set, [{ category: 19, exercise: null }, { category: 10, exercise: 49 }][i]));
    const file = buildFitActivity({ name: 'x', startedAt, elapsedSeconds: 2400, timerSeconds: 2100, sets });

    const decoder = new Decoder(Stream.fromByteArray(file));
    assert.equal(decoder.checkIntegrity(), true);
    const { messages, errors } = decoder.read();
    assert.deepEqual(errors, []);
    const [plank, bridge, unknown] = messages.setMesgs;
    assert.equal(messages.setMesgs.length, 3);
    assert.deepEqual([plank.category[0], plank.duration, plank.repetitions], ['plank', 30, undefined]);
    assert.deepEqual([bridge.category[0], bridge.repetitions, bridge.duration], ['hipRaise', 12, 45]);
    assert.equal(unknown.category[0], 'unknown');
    assert.equal(plank.categorySubtype?.[0], undefined, 'sama kategoria bez wskazania ćwiczenia');
    assert.equal(bridge.categorySubtype[0], 49);
});

const decodedSets = async (entries) => {
    const { Decoder, Stream } = await import('@garmin/fitsdk');
    const startedAt = new Date('2026-12-30T17:00:00.000Z');
    const sets = completedSets(entries).map((set) => toFitSet(set));
    const file = buildFitActivity({ name: 'x', startedAt, elapsedSeconds: 600, timerSeconds: 600, sets });
    return new Decoder(Stream.fromByteArray(file)).read().messages.setMesgs;
};
const clock = (set) => [set.startTime, set.timestamp].map((time) => time.toISOString().slice(11, 19));

test('zapisane godziny serii trafiają do pliku bez zmian', async () => {
    const sets = await decodedSets([
        { name: 'A', status: 'completed', duration: 30, endedAt: '2026-12-30T17:05:00.000Z' },
        { name: 'B', status: 'completed', duration: 45, endedAt: '2026-12-30T17:08:00.000Z' }
    ]);
    assert.deepEqual(sets.map(clock), [['17:04:30', '17:05:00'], ['17:07:15', '17:08:00']]);
});

test('brak godziny choć jednej serii: każda dostaje szacowany, kolejny przedział w czasie treningu', async () => {
    const sets = await decodedSets([
        { name: 'A', status: 'completed', duration: 100, endedAt: '2026-12-30T17:05:00.000Z' },
        { name: 'B', status: 'completed', duration: 200 },
        { name: 'C', status: 'completed' }
    ]);
    assert.deepEqual(sets.map(clock), [['17:01:30', '17:03:10'], ['17:04:40', '17:08:00'], ['17:09:30', '17:10:00']]);
    assert.deepEqual(sets.map((set) => set.duration), [100, 200, 30]);
});

const uploadedSets = async (uploads) => {
    const { Decoder, Stream } = await import('@garmin/fitsdk');
    const bytes = Buffer.from(await uploads()[0].options.body.get('file').arrayBuffer());
    return new Decoder(Stream.fromByteArray(bytes)).read().messages.setMesgs;
};

test('kategoria i ćwiczenie serii pochodzą z tabeli exercises, po identyfikatorze', async (t) => {
    const { uploads } = setup(t, { exercises: [{ id: 'deadBug', garmin_category: 11, garmin_exercise: 1 }] });
    await call();
    const [set] = await uploadedSets(uploads);
    assert.deepEqual([set.category[0], set.categorySubtype[0]], ['hipStability', 1]);
});

test('brak kolumn mapowania w bazie nie blokuje wysyłki', async (t) => {
    const { uploads } = setup(t, { exercises: new Error('column "garmin_category" does not exist') });
    assert.equal((await call()).data.garmin.status, 'sent');
    assert.equal((await uploadedSets(uploads))[0].category[0], 'unknown');
});

test('mapowanie: CSV i SQL są zgodne, a każdy kod istnieje w profilu Garmin', async () => {
    const { Profile } = await import('@garmin/fitsdk');
    const fs = require('node:fs');
    const path = require('node:path');
    const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'db', name), 'utf8');
    const csv = read('garmin-mapowanie-cwiczen.csv');
    const sql = read('2026-12-garmin-mapowanie.sql');
    assert.equal(csv.charCodeAt(0), 0xfeff);

    const rows = csv.slice(1).trim().split('\r\n').slice(1).map((line) => line.split(';'));
    const inSql = new Map([...sql.matchAll(/\('([^']+)', (\d+|NULL), (\d+|NULL)\)/g)].map((m) => [m[1], [m[2], m[3]]]));
    assert.equal(inSql.size, rows.length);
    for (const row of rows) {
        const [id, category, exercise] = [row[0], row.at(-2), row.at(-1)];
        assert.deepEqual(inSql.get(id), [category || 'NULL', exercise || 'NULL'], id);
        if (!category) continue;
        const name = Profile.types.exerciseCategory[category];
        assert.ok(name, `${id}: kategoria ${category}`);
        if (exercise) assert.ok(Profile.types[`${name}ExerciseName`][exercise], `${id}: ${name} ${exercise}`);
    }
});

test('opis aktywności: pełne nazwy i serie, bez ocen, w limicie długości', () => {
    const entry = (name, amount) => ({ name, status: 'completed', reps_or_time: amount, rating: 'hard', rir: 0 });
    const description = buildDescription(completedSets([
        entry('Bird Dog', '10'), entry('Bird Dog', '10'), entry('Bird Dog', '10'),
        entry('Side plank (Lewa)', '30 s'), entry('Side plank (Prawa)', '30 s'),
        entry('McGill curl-up', '8'), entry('McGill curl-up', '6')
    ]));
    assert.equal(description, [
        'Ćwiczenia i serie (powtórzenia lub czas według planu):',
        '• Bird Dog: 3 × 10',
        '• Side plank: L 30 s, P 30 s',
        '• McGill curl-up: 8, 6'
    ].join('\n'));

    const long = buildDescription(completedSets(Array.from({ length: 200 }, (_, i) => entry(`Ćwiczenie numer ${i}`, '10'))));
    assert.ok(long.length <= 2000 && long.endsWith('\n…'));
    assert.equal(buildDescription(completedSets(undefined)), '');
});

test('nazwa aktywności nie ujawnia bólu, części ciała ani trybu fazy', () => {
    assert.equal(activityName('Trening środa (lżejszy) (tryb ochronny)'), 'Trening środa');
    for (const title of ['Nerw Kulszowy: Neuro-Ślizgi', 'Odcinek Lędźwiowy: Flow', 'Trening kolana', '', undefined]) {
        assert.equal(activityName(title), 'Trening ExerciseApp');
    }
});

// --- Upload i autoryzacja ---

test('poprawny upload: health, jeden POST z kluczem i plikiem FIT, stan „wysłany”', async (t) => {
    const mock = setup(t);
    const response = await call();

    assert.equal(response.statusCode, 200);
    assert.equal(response.data.garmin.status, 'sent');
    assert.equal(storedStatus(), 'sent');
    assert.deepEqual(mock.calls.map((c) => c.url), [`${BASE_URL}/health`, `${BASE_URL}/upload`]);

    const { options } = mock.uploads()[0];
    assert.equal(options.headers['X-API-Key'], API_KEY);
    assert.equal(options.headers['Content-Type'], undefined);
    assert.equal(options.redirect, 'error');
    const file = options.body.get('file');
    assert.equal(file.name, 'exerciseapp-42.fit');
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(bytes.subarray(8, 12).toString(), '.FIT');
    for (const secretText of ['krzyż', 'Dead Bug', 'lżejszy']) assert.equal(bytes.includes(secretText), false);

    assert.equal(options.body.get('name'), 'Trening środa');
    assert.equal(options.body.get('start_time'), '2026-12-30T17:00:00.000Z');
    const description = options.body.get('description');
    assert.match(description, /Dead Bug: 1 × 10/);
    assert.doesNotMatch(description, /krzyż|hard/);
});

test('gdy mikroserwis nie zapisze opisu, użytkownik się o tym dowiaduje', async (t) => {
    setup(t, { fetchPlan: { upload: [reply(200, { status: 'ok' })] } });
    const { garmin } = (await call()).data;
    assert.deepEqual([garmin.status, garmin.code], ['sent', 'sent_without_details']);
    assert.equal(garminClient.classifyResponse(200, { status: 'ok', details: 'failed' }, { expectsDetails: true }).code, 'sent_without_details');
});

test('tylko właściciel wysyła; inni nie dochodzą do bazy ani do Railway', async (t) => {
    const mock = setup(t, { user: 'auth0|obcy', rows: [session({ user_id: 'auth0|obcy' })] });
    // Identyfikator z treści żądania nie ma znaczenia.
    const response = await call({ sessionId: '42', userId: OWNER });
    assert.equal(response.statusCode, 403);
    assert.equal(db.log.length, 0);
    assert.equal(mock.calls.length, 0);

    currentUser = null;
    assert.equal((await call()).statusCode, 401);
    assert.equal(mock.calls.length, 0);
});

test('cudza sesja nie istnieje nawet dla właściciela', async (t) => {
    const mock = setup(t, { rows: [session({ user_id: 'auth0|obcy' })] });
    assert.equal((await call()).statusCode, 404);
    assert.equal(mock.calls.length, 0);
});

test('nagłówek x-dev-user-id nie podszywa się pod właściciela w funkcji Garmin', async () => {
    const event = { headers: { 'x-dev-user-id': OWNER } };
    assert.equal(await realAuth.getUserIdFromEvent(event), OWNER);
    await assert.rejects(realAuth.getUserIdFromEvent(event, { allowDevHeader: false }), /Unauthorized/);
});

test('brak konfiguracji, także adres bez HTTPS, wyłącza integrację', async (t) => {
    for (const env of [{ GARMIN_OWNER_USER_ID: '' }, { GARMIN_UPLOADER_API_KEY: '' }, { GARMIN_UPLOADER_URL: 'http://uploader.example' }]) {
        const mock = setup(t, { env });
        assert.equal((await call()).statusCode, 409);
        assert.equal(mock.calls.length, 0);
        assert.equal(garminClient.getAvailability(OWNER), 'not_configured');
    }
});

test('log braku konfiguracji podaje nazwy zmiennych, bez wartości', (t) => {
    const warn = t.mock.method(console, 'warn', () => {});
    garminClient.getAvailability(OWNER, { GARMIN_UPLOADER_URL: 'http://uploader.example', GARMIN_UPLOADER_API_KEY: API_KEY });
    const line = warn.mock.calls[0].arguments.join(' ');
    assert.match(line, /brak GARMIN_OWNER_USER_ID/);
    assert.match(line, /nie zaczyna się od https/);
    assert.ok(!line.includes(API_KEY) && !line.includes('uploader.example'));
});

test('złe żądania są odrzucane przed wysyłką', async (t) => {
    const mock = setup(t, { rows: [session({}, { status: 'interrupted' })] });
    assert.equal((await call({}, 'GET')).statusCode, 405);
    assert.equal((await call({ sessionId: '1; DROP' })).statusCode, 400);
    assert.equal((await call()).statusCode, 400);
    assert.equal(mock.calls.length, 0);
});

// --- Cold start, błędy, timeouty ---

const wake = (health) => {
    let clock = 0;
    const mock = mockFetch({ health });
    const run = garminClient.sendActivity(
        { config: { baseUrl: BASE_URL, apiKey: API_KEY }, file: Buffer.from('x'), fileName: 'a.fit' },
        { fetchImpl: mock.fetchImpl, now: () => clock, sleep: async (ms) => { clock += ms; } }
    );
    return run.then((outcome) => ({ outcome, mock }));
};

test('cold start: ponawia health do skutku, potem wysyła raz', async () => {
    const { outcome, mock } = await wake([new TypeError('fetch failed'), reply(502, null), reply(200, {})]);
    assert.equal(outcome.status, 'sent');
    assert.equal(mock.calls.length, 4);
    assert.equal(mock.uploads().length, 1);
});

test('serwis nie wstaje: błąd po ograniczonej liczbie prób, bez POST', async () => {
    const { outcome, mock } = await wake(Array(100).fill(reply(502, null)));
    assert.deepEqual(outcome, { status: 'error', code: 'unavailable' });
    assert.ok(mock.calls.length <= 10);
    assert.equal(mock.uploads().length, 0);
});

test('klasyfikacja odpowiedzi: pewny błąd, pewny sukces albo wynik niejednoznaczny', () => {
    const cases = [
        [200, { status: 'ok' }, 'sent'],
        [200, null, 'unknown'],
        [401, { detail: 'Nieprawidłowy lub brakujący klucz API.' }, 'error'],
        [413, null, 'error'],
        [500, { detail: 'Błąd wysyłki do Garmin: Upload error: API Error 409 - Duplicate Activity.' }, 'sent'],
        [500, { detail: 'Błąd sesji Garmin: brak zmiennej GARMIN_TOKENS' }, 'error'],
        [500, { detail: 'Błąd autoryzacji Garmin, wygeneruj nowy token: x' }, 'error'],
        [500, { detail: 'Błąd wysyłki do Garmin: Upload error: API Error 412' }, 'error'],
        [500, { detail: "Garmin odrzucił plik: [{'messages': [{'content': 'bad file'}]}]" }, 'error'],
        [500, { detail: 'Błąd wysyłki do Garmin: Upload error: API Error 503' }, 'unknown'],
        [500, { detail: 'Błąd wysyłki do Garmin: Upload error: API Error 408' }, 'unknown'],
        [500, { detail: 'Błąd wysyłki do Garmin: Connection error: timed out' }, 'unknown'],
        [500, null, 'unknown'],
        [502, null, 'unknown'],
        [504, null, 'unknown']
    ];
    for (const [status, body, expected] of cases) {
        assert.equal(garminClient.classifyResponse(status, body).status, expected, `${status} ${body?.detail}`);
    }
});

test('brak potwierdzenia importu: błąd z własnym komunikatem, inne 422 bez zmian', async () => {
    const { describeGarminState } = await import('../shared/garmin-sync.mjs');
    const outcome = garminClient.classifyResponse(422, { detail: 'Garmin nie potwierdził utworzenia aktywności.' });
    assert.deepEqual(outcome, { status: 'error', code: 'unconfirmed' });
    assert.deepEqual(describeGarminState(outcome), { text: 'Garmin nie potwierdził importu.', actionLabel: 'Ponów' });
    assert.equal(garminClient.classifyResponse(422, { detail: [{ msg: 'Field required' }] }).code, 'rejected');
});

// --- Duplikaty ---

test('dwa równoczesne żądania dają jeden POST, a wysłany trening nie wychodzi drugi raz', async (t) => {
    const mock = setup(t);
    const responses = await Promise.all([call(), call()]);
    assert.deepEqual(responses.map((r) => r.data.garmin.status).sort(), ['sending', 'sent']);

    assert.equal((await call({ sessionId: '42', confirmResend: true })).data.garmin.status, 'sent');
    assert.equal(mock.uploads().length, 1);
});

test('timeout POST: stan niejednoznaczny, ponowienie tylko za wyraźną zgodą', async (t) => {
    const timeout = Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    const mock = setup(t, { fetchPlan: { upload: [timeout, OK] } });

    assert.equal((await call()).data.garmin.status, 'unknown');
    assert.equal((await call()).data.garmin.status, 'unknown');
    assert.equal(mock.uploads().length, 1);

    assert.equal((await call({ sessionId: '42', confirmResend: true })).data.garmin.status, 'sent');
    assert.equal(mock.uploads().length, 2);
});

test('pewny błąd można ponowić bez potwierdzenia', async (t) => {
    const mock = setup(t, { fetchPlan: { upload: [reply(401, {}), OK] } });
    assert.equal((await call()).data.garmin.code, 'api_key');
    assert.equal((await call()).data.garmin.status, 'sent');
    assert.equal(mock.uploads().length, 2);
});

test('przerwana funkcja: stary stan „wysyłanie” jest niejednoznaczny, świeży blokuje', async (t) => {
    const at = (msAgo) => ({ garmin: { status: 'sending', code: 'sending', updatedAt: new Date(Date.now() - msAgo).toISOString() } });
    const mock = setup(t, { rows: [session({}, at(5000))] });
    assert.equal((await call({ sessionId: '42', confirmResend: true })).data.garmin.status, 'sending');

    db = fakeDb([session({}, at(10 * 60 * 1000))]);
    assert.equal((await call()).data.garmin.status, 'unknown');
    assert.equal(mock.calls.length, 0);
});

// --- Klucz API i niezależność zapisu treningu ---

test('klucz API nie trafia do odpowiedzi, logów, bazy ani plików przeglądarki', async (t) => {
    const mock = setup(t, { fetchPlan: { upload: [reply(500, { detail: 'Błąd wysyłki do Garmin: x' })] } });
    const response = await call();
    assert.equal(mock.uploads().length, 1);
    for (const text of [response.body, ...mock.logs, JSON.stringify([...db.sessions.values()])]) {
        assert.equal(text.includes(API_KEY), false);
    }

    const browserFiles = ['training.js', 'service-worker.js', 'index.html', 'app.js', 'apiClient.js', 'garminStore.js', 'ui/garminSync.js', 'shared/garmin-sync.mjs', 'netlify.toml'];
    for (const file of browserFiles) assert.doesNotMatch(read(file), /GARMIN_UPLOADER|X-API-Key/, file);
});

test('zapis treningu nie zależy od Garmin i nie przyjmuje stanu wysyłki z przeglądarki', async () => {
    for (const file of ['netlify/functions/save-session.js', 'netlify/functions/save-session/session-transaction.js']) {
        assert.doesNotMatch(read(file), /require\([^)]*garmin/i, file);
    }

    const { executeSaveSessionTransaction } = require(resolveAppModule('save-session/session-transaction.js'));
    let saved;
    const client = {
        query: async (sql, params) => {
            if (sql.includes('INSERT INTO training_sessions')) {
                saved = JSON.parse(params[4]);
                return { rows: [{ session_id: '77' }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }
    };
    const result = await executeSaveSessionTransaction(client, OWNER, {
        planId: 'p', startedAt: '2026-12-30T17:00:00Z', completedAt: '2026-12-30T17:40:00Z',
        session_data: { sessionLog: [], garmin: { status: 'sent' } }
    });
    assert.equal(result.sessionId, '77');
    assert.equal('garmin' in saved, false);
});

test('ustawienie włączenia integracji zapisuje się na serwerze i wraca po ponownym uruchomieniu', async () => {
    global.window = {};
    const { state, mergeSettings } = await import('../state.js');
    mergeSettings({ garminEnabled: true });
    assert.equal(state.settings.garminEnabled, true);

    const { mergeServerOwnedState } = require(resolveAppModule('save-settings.js'));
    assert.equal(mergeServerOwnedState({}, { garminEnabled: true }).garminEnabled, true);
});

// --- Przeglądarka ---

test('przeglądarka: jedno żądanie mimo wielu kliknięć, ponowienie niejednoznacznego po potwierdzeniu', async () => {
    const { createGarminSync } = await import('../shared/garmin-sync.mjs');
    const sent = [];
    let consent = false;
    let failure = null;
    const sync = createGarminSync({
        send: async (id, options) => {
            sent.push(options);
            if (failure) throw failure;
            return { status: 'sent', code: 'sent' };
        },
        confirmResend: () => consent,
        onState: () => {}
    });

    await Promise.all([sync.run(1), sync.run(1)]);
    assert.equal(sent.length, 1);
    assert.equal(await sync.run(1, { status: 'sent' }), null);

    failure = new TypeError('Failed to fetch');
    assert.equal((await sync.run(2)).status, 'unknown');
    assert.equal(sent.length, 2, 'bez automatycznego ponowienia');
    assert.equal(await sync.run(2, { status: 'unknown' }), null);
    consent = true;
    failure = null;
    await sync.run(2, { status: 'unknown' });
    assert.equal(sent.at(-1).confirmResend, true);

    failure = Object.assign(new Error('forbidden'), { status: 403 });
    assert.deepEqual(await sync.run(3), { status: 'error', code: 'request' });
});
