// netlify/functions/_garmin-exercises.js
// Wykonane serie z logu treningu: jako serie pliku FIT i jako opis aktywności z pełnymi nazwami.
// Bez ocen, bólu i notatek. Liczby powtórzeń i czasy to wartości z planu, tak jak pokazuje je aplikacja.
'use strict';

const MAX_DESCRIPTION_LENGTH = 2000;
const CATEGORY_UNKNOWN = 65534;
const SIDE_SUFFIX = /\s*\((Lewa|Prawa)\)/i;

// Kategorie z profilu FIT. Tylko nazwy jednoznaczne; reszta zostaje „nieznana”, bo zgadywanie dawałoby błędne wpisy.
const CATEGORY_PATTERNS = [
    [/\b(wood ?chop|cable chop)\b/i, 4],
    [/\bcarry\b/i, 3],
    [/\b(plank|side bridge)\b/i, 19],
    [/\bcurl-up\b/i, 6],
    [/\bleg raise\b/i, 16],
    [/\b(hip thrust|glute bridge|back bridge)\b/i, 10],
    [/\bdeadlift\b/i, 8],
    [/\b(clamshell|hip abduction|band walk)\b/i, 11],
    [/\blunge\b/i, 17],
    [/\b(squat|wall sit)\b/i, 28],
    [/\bpush-up\b/i, 22],
    [/\brow\b/i, 23]
];

const exerciseCategory = (name) => CATEGORY_PATTERNS.find(([pattern]) => pattern.test(name))?.[1] ?? CATEGORY_UNKNOWN;

function completedSets(sessionLog) {
    return (Array.isArray(sessionLog) ? sessionLog : [])
        .filter((entry) => entry && entry.status === 'completed' && !entry.isRest && entry.name)
        .map((entry) => {
            const rawName = String(entry.name);
            const side = SIDE_SUFFIX.exec(rawName)?.[1];
            const amount = String(entry.reps_or_time ?? '').trim();
            const endedAt = new Date(entry.endedAt || NaN);
            return {
                name: rawName.replace(SIDE_SUFFIX, '').trim(),
                side: side ? side[0].toUpperCase() : '',
                amount,
                repetitions: /^\d{1,3}$/.test(amount) ? Number(amount) : null,
                durationSeconds: Number(entry.duration) > 0 ? Number(entry.duration) : null,
                // Starsze sesje nie mają godziny serii.
                endedAt: Number.isNaN(endedAt.getTime()) ? null : endedAt
            };
        });
}

const toFitSet = (set) => ({
    category: exerciseCategory(set.name),
    repetitions: set.repetitions,
    durationSeconds: set.durationSeconds,
    endedAt: set.endedAt
});

function formatAmounts(sets) {
    const values = sets.map((set) => [set.side, set.amount || '—'].filter(Boolean).join(' '));
    const isUniform = values.every((value) => value === values[0]);
    return isUniform ? `${values.length} × ${values[0]}` : values.join(', ');
}

function buildDescription(sets) {
    if (sets.length === 0) return '';
    const byName = new Map();
    sets.forEach((set) => byName.set(set.name, [...(byName.get(set.name) || []), set]));

    const lines = ['Ćwiczenia i serie (powtórzenia lub czas według planu):'];
    for (const [name, group] of byName) lines.push(`• ${name}: ${formatAmounts(group)}`);

    const text = lines.join('\n');
    if (text.length <= MAX_DESCRIPTION_LENGTH) return text;
    const cut = text.slice(0, MAX_DESCRIPTION_LENGTH - 2);
    return `${cut.slice(0, cut.lastIndexOf('\n'))}\n…`;
}

module.exports = { completedSets, toFitSet, buildDescription, exerciseCategory };
