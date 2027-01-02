// netlify/functions/_exercise-record.js
'use strict';

/** Sprawdzenie ćwiczenia przed zapisem. Od tych pól zależy filtr bezpieczeństwa, więc błąd zatrzymuje zapis, a nie jest poprawiany po cichu. */

const { FIELDS, OPTIONS, findMissing, isEmpty } = require('../../shared/exercise-dictionary.js');
const GARMIN_CATALOG = require('../../shared/garmin-catalog.json');
const { validateTempoString } = require('./_tempo-validator.js');
const { findSvgProblem } = require('./_exercise-svg.js');

const COLUMNS = Object.keys(FIELDS);
const NO_EQUIPMENT = ['none'];
const TEMPO_FIELDS = COLUMNS.filter((key) => key === 'default_tempo' || key.startsWith('tempo_'));
const LOAD_LABELS = { spine_load_level: 'kręgosłupa', knee_load_level: 'kolan', shoulder_load_level: 'barków' };
const YOUTUBE_ID = /^(?:[\w-]{11}|(?:https?:\/\/)?(?:www\.|m\.)?(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:v\/|embed\/|watch\?(?:[^#\s]*&)?v=))[\w-]{11}(?:[?&#]\S*)?)$/;
const TEMPO_ERRORS = {
    iso_contains_seconds: 'Opis izometrii nie może zawierać czasu w sekundach.',
    missing_space_after_colon: 'Po dwukropku wstaw spację.'
};
// Silnik odczytuje trzecią fazę jako jedną cyfrę. Tempo 0-0-0 jest dozwolone: mają je ćwiczenia oddechowe.
const TEMPO_PHASES = /^(\d+)-(\d+)-(\d+|x):/i;
const MAX_TEMPO_PHASE = 9;
const TEMPO_FORMAT = 'Zapisz tempo jako „3-1-3: opis” albo „Izometria: opis”.';

const findOption = (key, value) => Object.keys(OPTIONS[key]).find((option) => option.toLowerCase() === String(value).trim().toLowerCase()) ?? value;

const cleanText = (value, key) => (key === 'description' ? value : value.replace(/\s*[\r\n]+\s*/g, ' ')).trim() || null;
const hasControlCharacters = (value) => /\p{Cc}/u.test(value.replace(/[\n\r\t]/g, ''));

const CLEANERS = {
    // Inny typ niż tekst zostaje bez zmian, żeby odrzuciła go walidacja.
    text: (value, key) => (typeof value === 'string' ? cleanText(value, key) : value),
    svg: (value) => (typeof value === 'string' ? value.trim() || null : value),
    reference: (value) => (typeof value === 'string' ? value.trim() || null : value),
    choice: (value, key) => findOption(key, value),
    list: (value, key) => [...new Set((Array.isArray(value) ? value : String(value).split(',')).map((item) => findOption(key, item)))],
    // Kolejność kluczy jak w jsonb, żeby zapis bez zmian nie wyglądał na zmianę.
    interval: (value) => ({ rest: value.rest ?? null, work: value.work ?? null })
};

/** Rekord z samymi kolumnami formularza. Pól nieobecnych w input nie zmienia. */
function buildRecord(input, existing = {}) {
    const record = {};
    for (const [key, { type }] of Object.entries(FIELDS)) {
        const value = Object.hasOwn(input, key) ? input[key] : existing[key];
        const cleaned = isEmpty(value) ? null : (CLEANERS[type]?.(value, key) ?? value);
        record[key] = cleaned ?? (type === 'list' ? [] : null);
    }
    const equipment = record.equipment.filter((item) => !['', 'none', 'brak'].includes(String(item).trim().toLowerCase()));
    record.equipment = equipment.length > 0 ? equipment : NO_EQUIPMENT;
    if (record.conditioning_style !== 'interval') record.recommended_interval_sec = null;
    return record;
}

const isIntegerIn = (value, { min, max }) => Number.isInteger(value) && value >= min && value <= max;

const CHECKS = {
    text: (value, key, { max }) => {
        if (typeof value !== 'string' || hasControlCharacters(value)) return 'Tekst zawiera niedozwolone znaki.';
        if (value.length > max) return `Tekst jest za długi (najwyżej ${max} znaków).`;
        return /[<>]/.test(value) ? 'Znaki < i > są niedozwolone.' : null;
    },
    svg: (value) => (typeof value !== 'string' || hasControlCharacters(value) ? 'To nie jest poprawny kod SVG.' : null),
    choice: (value, key) => (Object.hasOwn(OPTIONS[key], value) ? null : 'Wybierz wartość z listy.'),
    boolean: (value) => (typeof value === 'boolean' ? null : 'Wybierz wartość.'),
    list: (value, key) => {
        const unknown = value.filter((item) => !Object.hasOwn(OPTIONS[key], item) && !(key === 'equipment' && item === 'none'));
        return unknown.length > 0 ? `Nieznane wartości: ${unknown.map((item) => String(item).slice(0, 40)).join(', ')}.` : null;
    },
    integer: (value, key, field) => (isIntegerIn(value, field) ? null : `Podaj liczbę całkowitą od ${field.min} do ${field.max}.`),
    interval: ({ work, rest }, key, { max }) => {
        if (work === null || rest === null) return null; // brak zgłasza findMissing
        return isIntegerIn(work, { min: 1, max }) && isIntegerIn(rest, { min: 0, max }) ? null : `Podaj pełne sekundy: praca od 1, przerwa od 0, najwyżej ${max}.`;
    }
};

function findTempoError(value) {
    const { ok, reason } = validateTempoString(value);
    if (!ok) return TEMPO_ERRORS[reason] || TEMPO_FORMAT;
    const phases = value.match(TEMPO_PHASES)?.slice(1) ?? []; // izometria nie ma faz
    return phases.some((phase) => Number(phase) > MAX_TEMPO_PHASE) ? `Jedna faza tempa może trwać najwyżej ${MAX_TEMPO_PHASE} sekund.` : null;
}

/** [{ field, message }]. Animację sprawdza tylko wtedy, gdy została zmieniona. */
function findRecordErrors(record, { isAnimationChanged = false } = {}) {
    const errors = findMissing(record);
    const add = (field, message) => { if (message && !errors.some((error) => error.field === field)) errors.push({ field, message }); };

    for (const [key, field] of Object.entries(FIELDS)) {
        if (!isEmpty(record[key])) add(key, CHECKS[field.type]?.(record[key], key, field));
    }
    for (const key of TEMPO_FIELDS) if (!isEmpty(record[key])) add(key, findTempoError(record[key]));

    if (!isEmpty(record.name) && !/\p{L}/u.test(record.name)) add('name', 'Nazwa musi zawierać litery.');
    if (!isEmpty(record.max_recommended_reps) && !isEmpty(record.max_recommended_duration)) {
        add('max_recommended_reps', 'Podaj tylko jedno maksimum: powtórzenia albo czas.');
    }
    if (record.youtube_url && !YOUTUBE_ID.test(record.youtube_url)) add('youtube_url', 'To nie jest link do filmu YouTube.');
    if (record.animation_svg && isAnimationChanged) add('animation_svg', findSvgProblem(record.animation_svg));

    const garminCategory = GARMIN_CATALOG[record.garmin_category];
    if (record.garmin_category !== null && !garminCategory) add('garmin_category', 'Nieznana kategoria Garmina.');
    if (record.garmin_exercise !== null && !garminCategory?.exercises[record.garmin_exercise]) add('garmin_exercise', 'Tego ćwiczenia nie ma w wybranej kategorii Garmina.');
    return errors;
}

function describeStep(from, to) {
    const step = to.difficulty_level - from.difficulty_level;
    const problems = [];
    if (step < 0 || step > 1) problems.push(`poziom trudności ${from.difficulty_level} → ${to.difficulty_level}`);
    for (const [key, label] of Object.entries(LOAD_LABELS)) {
        if (from[key] === 'low' && to[key] === 'high') problems.push(`skok z małego na duże obciążenie ${label}`);
    }
    return problems.length > 0 ? `${from.name} → ${to.name}: ${problems.join(', ')}. Aplikacja zaproponuje tę zamianę automatycznie.` : null;
}

/**
 * Powiązania progresji, według zasad z db/2026-12-audyt-e-progresje.sql.
 * others: pozostałe ćwiczenia z bazy. Błędy zatrzymują zapis, ostrzeżenia trzeba potwierdzić.
 */
function checkProgression(id, record, others) {
    const byId = new Map(others.map((row) => [row.id, row]));
    const nextId = record.next_progression_id;
    const fail = (message) => ({ errors: [{ field: 'next_progression_id', message }], warnings: [] });
    if (nextId !== null) {
        if (nextId === id) return fail('Ćwiczenie nie może być własną progresją.');
        if (!byId.has(nextId)) return fail('Następne ćwiczenie nie istnieje.');
        const visited = new Set();
        for (let current = nextId; current && !visited.has(current); current = byId.get(current)?.next_progression_id) {
            if (byId.get(current)?.next_progression_id === id) return fail('To powiązanie tworzy pętlę progresji.');
            visited.add(current);
        }
    }
    const self = { ...record, id };
    const warnings = [
        nextId !== null && describeStep(self, byId.get(nextId)),
        ...others.filter((row) => row.next_progression_id === id).map((row) => describeStep(row, self))
    ].filter(Boolean);
    return { errors: [], warnings };
}

/** Możliwe sprzeczności między polami klinicznymi. Nie są błędem (np. zwis na drążku), więc zapis wymaga tylko potwierdzenia. */
function findClinicalWarnings(record) {
    const warnings = [];
    if (record.is_foot_loading === false && (record.position === 'standing' || record.impact_level !== 'low')) {
        warnings.push('„Obciąża stopę: nie” przy pozycji stojącej albo wstrząsach. Filtr przy urazie stopy może przepuścić to ćwiczenie.');
    }
    if (record.tolerance_tags.length > 0 && record.spine_motion_profile !== 'neutral') {
        warnings.push('„Dobre przy nietolerancji” przy ruchu kręgosłupa innym niż neutralny. Ćwiczenie może trafić do osoby, której ten ruch szkodzi.');
    }
    return warnings;
}

const normalizeName = (name) => String(name).trim().replace(/\s+/g, ' ').toLowerCase();
/** Usuwanie i wybór progresji odbywają się po nazwie, więc nie może się powtarzać. */
const findNameError = (record, others) => (others.some(({ name }) => normalizeName(name) === normalizeName(record.name))
    ? { field: 'name', message: 'Ćwiczenie o tej nazwie już istnieje.' } : null);

const POLISH_L = { ł: 'l', Ł: 'L' };

/** „Side Plank Reach” → sidePlankReach. */
function buildExerciseId(name) {
    const words = String(name).replace(/[łŁ]/g, (letter) => POLISH_L[letter]).normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean);
    const id = words.map((word, index) => (index === 0 ? word[0].toLowerCase() : word[0].toUpperCase()) + word.slice(1).toLowerCase()).join('').slice(0, 80);
    return /^[a-z]/.test(id) ? id : `exercise${id}`;
}

module.exports = { COLUMNS, buildRecord, findRecordErrors, checkProgression, findClinicalWarnings, findNameError, buildExerciseId };
