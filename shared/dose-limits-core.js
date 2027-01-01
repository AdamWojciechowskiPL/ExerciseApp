// ExerciseApp/shared/dose-limits-core.js
// Limity dawki ćwiczenia: sufit po „za trudne” i dolna granica po „za łatwe”.
// Wspólne dla serwera (plan) i telefonu (protokoły, suwak, wymiana). Opis reguł: docs/plan-limity-dawki.md

const DoseLimitsCore = (() => {
    const KEEP_AFTER_HARD = 0.9;        // suma po „za trudne” względem wykonanej
    const MIN_SET_SHARE = 0.75;         // poniżej tej części limitu serii lepiej zdjąć serię, niż dalej ją skracać
    const RAISE_FACTOR = 1.1;
    const SUCCESSES_TO_RAISE = 2;
    const SUCCESS_SHARE = 0.9;
    const FLOOR_MAX_AGE_DAYS = 30;
    const MIN_MEASURED_SECONDS = 5;     // krótszy pomiar to przypadkowe kliknięcie
    const MAX_USEFUL_SETS = 5;
    const DEFAULT_MAX = { sec: Infinity, reps: 25 }; // gdy baza nie podaje maksimum; jak w generatorze
    const MAX_ROUNDS_PER_SIDE = 2;      // zamiennik na stronę za ćwiczenie obustronne; jak w generatorze
    const MINIMUM = { sec: 10, reps: 3 };
    const SHORT_SET = { sec: 15, reps: 3 };
    const UNLIMITED_CATEGORIES = new Set(['breathing', 'muscle_relaxation']);
    const LONG_SET_SECONDS = 180;
    const DAY_MS = 24 * 60 * 60 * 1000;
    const EPSILON = 1e-9;

    const roundDown = (value, step) => Math.floor(value / step + EPSILON) * step;
    const roundUp = (value, step) => Math.ceil(value / step - EPSILON) * step;
    const stepFor = (unit, value) => {
        if (unit === 'reps') return 1;
        return value >= LONG_SET_SECONDS ? 60 : 5;
    };
    const field = (ex, camel, snake) => ex?.[camel] ?? ex?.[snake];

    // --- Zapis dawki ---

    /** „45 s/str.” → { unit: 'sec', value: 45, perSide: true }. Dawka bez liczby („MAX”) daje null. */
    function parseDose(repsOrTime) {
        const text = String(repsOrTime ?? '').trim().toLowerCase();
        const perSide = /\/\s*str|stron/.test(text);
        const clean = text.replace(/\/\s*str\.?|\s*(na\s+)?stron.*/g, '').trim();
        const number = parseFloat(clean.replace(',', '.'));
        if (!Number.isFinite(number) || number <= 0) return null;
        if (clean.includes('min')) return { unit: 'sec', value: Math.round(number * 60), perSide, inMinutes: true };
        if (/\d\s*s/.test(clean)) return { unit: 'sec', value: Math.round(number), perSide, inMinutes: false };
        return { unit: 'reps', value: Math.round(number), perSide, inMinutes: false };
    }

    function formatDose({ unit, value, perSide, inMinutes }) {
        const suffix = perSide ? '/str.' : '';
        if (unit === 'reps') return `${value}${suffix}`;
        return inMinutes && value % 60 === 0 ? `${value / 60} min${suffix}` : `${value} s${suffix}`;
    }

    const isOneSided = (ex) => Boolean(field(ex, 'isUnilateral', 'is_unilateral')) || parseDose(ex?.reps_or_time)?.perSide === true;
    const declaredSets = (ex) => Math.max(1, parseInt(String(ex?.sets ?? 1).split('-').pop(), 10) || 1);

    /** Serie na jedną stronę: w planie pole sets liczy obie strony razem (jak w training/flatPlanGenerator.js). */
    const roundsOf = (ex) => (isOneSided(ex) ? Math.ceil(declaredSets(ex) / 2) : declaredSets(ex));
    const setsFromRounds = (ex, rounds) => String(isOneSided(ex) ? rounds * 2 : rounds);

    const isLimitable = (ex) => !UNLIMITED_CATEGORIES.has(String(field(ex, 'categoryId', 'category_id') || '').toLowerCase())
        && parseDose(ex?.reps_or_time) !== null;

    // --- Reguły liczbowe ---

    /** Największa dawka nie większa od n × value, która mieści się w suficie. */
    function fitUnderCeiling(n, value, ceiling, unit) {
        const top = Math.min(value, ceiling.set);
        for (let rounds = n; rounds > 1; rounds--) {
            if (rounds * top <= ceiling.total) return { n: rounds, value: top };
            const shorter = roundDown(ceiling.total / rounds, stepFor(unit, top));
            if (shorter >= Math.min(top, MIN_SET_SHARE * ceiling.set)) return { n: rounds, value: Math.min(top, shorter) };
        }
        return { n: 1, value: Math.min(top, ceiling.total) };
    }

    function liftToFloor(n, value, floor) {
        const lifted = Math.max(value, floor.set);
        const neededSets = Math.ceil(floor.total / lifted - EPSILON);
        return { n: Math.max(n, Math.min(neededSets, MAX_USEFUL_SETS)), value: lifted };
    }

    /** Sufit po podniesieniu: zawsze dopuszcza co najmniej jeden krok więcej niż n × value. */
    function raiseCeiling(ceiling, n, value, unit) {
        const step = stepFor(unit, value);
        const extraSet = value <= SHORT_SET[unit] ? (n + 1) * value : 0;
        return {
            set: Math.max(ceiling.set, value + step),
            total: Math.max(ceiling.total, roundUp(n * value * RAISE_FACTOR, step), n * (value + step), extraSet)
        };
    }

    /** Sufit po „za trudne”: performed to wartości serii wykonanych na słabszą stronę, planned to seria z planu. */
    function ceilingAfterHard(performed, unit, planned = 0) {
        const best = Math.max(...performed);
        const longest = best < planned ? roundDown(best, stepFor(unit, best)) : best;
        const total = performed.reduce((sum, value) => sum + value, 0);
        return {
            set: Math.max(MINIMUM[unit], longest),
            total: Math.max(MINIMUM[unit], roundDown(total * KEEP_AFTER_HARD, stepFor(unit, longest)))
        };
    }

    const fitsUnder = (n, value, ceiling) => value <= ceiling.set && n * value <= ceiling.total;

    // --- Limity z historii zdarzeń ---

    const emptyLimit = () => ({ ceiling: null, floor: null, successes: 0, promotionDeclinedAt: null });

    /**
     * Odtwarza limity jednego ćwiczenia ze zdarzeń w kolejności od najstarszego.
     * max: największa dawka serii z bazy ćwiczeń ({ sec, reps }); sufit, który jej nie ogranicza, znika.
     */
    function foldEvents(events, max = {}) {
        const limits = { sec: emptyLimit(), reps: emptyLimit() };
        const keepUseful = (ceiling, unit) => (max[unit] > 0 && ceiling.set >= max[unit] && ceiling.total >= MAX_USEFUL_SETS * max[unit] ? null : ceiling);

        for (const event of events) {
            if (event.kind === 'clear') {
                limits.sec = emptyLimit();
                limits.reps = emptyLimit();
                continue;
            }
            const limit = limits[event.unit];
            if (!limit) continue;
            const n = Number(event.sets);
            const set = Number(event.set_value);
            const total = Number(event.total_value);

            if (event.kind === 'hard' || event.kind === 'manual') {
                const isStricter = event.kind === 'hard' && limit.ceiling;
                limit.ceiling = isStricter
                    ? { set: Math.min(limit.ceiling.set, set), total: Math.min(limit.ceiling.total, total) }
                    : { set, total };
                if (limit.floor && (limit.floor.set > limit.ceiling.set || limit.floor.total > limit.ceiling.total)) limit.floor = null;
                limit.successes = 0;
            } else if (event.kind === 'easy') {
                const isSamePhase = limit.floor && limit.floor.phase === (event.phase || null);
                const isHigher = !isSamePhase || total >= limit.floor.total;
                limit.floor = isHigher ? { set, total, phase: event.phase || null, at: event.created_at } : { ...limit.floor, at: event.created_at };
                if (limit.ceiling) limit.ceiling = keepUseful(raiseCeiling(limit.ceiling, n, set, event.unit), event.unit);
                limit.successes = 0;
            } else if (event.kind === 'success') {
                if (limit.ceiling) limit.successes++;
            } else if (event.kind === 'raise') {
                if (limit.ceiling) limit.ceiling = keepUseful(raiseCeiling(limit.ceiling, n, set, event.unit), event.unit);
                limit.successes = 0;
            } else if (event.kind === 'raise_declined') {
                limit.successes = 0;
            } else if (event.kind === 'promotion_declined') {
                limit.promotionDeclinedAt = event.created_at;
            } else if (event.kind === 'clear_ceiling') {
                limit.ceiling = null;
                limit.successes = 0;
            } else if (event.kind === 'clear_floor') {
                limit.floor = null;
            }
        }
        return limits;
    }

    const hasLimits = (limits) => Boolean(limits && ['sec', 'reps'].some((unit) => limits[unit]?.ceiling || limits[unit]?.floor));

    // --- Zastosowanie w planie ---

    /** Dolna granica działa w fazie, w której padła ocena, poza dniami lekkimi i ochroną przy bólu. */
    function isFloorActive(floor, { phaseId, isLightDay, isProtected, lastDoneAt, now = Date.now() } = {}) {
        if (!floor || isLightDay || isProtected || !phaseId || floor.phase !== phaseId) return false;
        const latest = Math.max(new Date(floor.at || 0).getTime(), new Date(lastDoneAt || 0).getTime());
        return now - latest <= FLOOR_MAX_AGE_DAYS * DAY_MS;
    }

    /**
     * Dawka zgodna z limitami. floorContext bez danych wyłącza dolną granicę.
     * Zwraca { sets, reps_or_time, isCapped, isLifted }.
     */
    function applyLimits(ex, limits, floorContext = {}) {
        const unchanged = { sets: String(ex.sets), reps_or_time: ex.reps_or_time, isCapped: false, isLifted: false };
        const dose = parseDose(ex.reps_or_time);
        if (!limits || !isLimitable(ex)) return unchanged;
        const { ceiling, floor } = limits[dose.unit] || {};
        const before = { n: roundsOf(ex), value: dose.value };
        let after = before;

        if (isFloorActive(floor, floorContext)) {
            const max = Number(dose.unit === 'sec' ? field(ex, 'maxDuration', 'max_recommended_duration') : field(ex, 'maxReps', 'max_recommended_reps')) || DEFAULT_MAX[dose.unit];
            after = liftToFloor(after.n, after.value, { ...floor, set: Math.min(floor.set, max) });
        }
        const lifted = after;
        if (ceiling) after = fitUnderCeiling(after.n, after.value, ceiling, dose.unit);
        if (after.n === before.n && after.value === before.value) return { ...unchanged, isLifted: false };

        return {
            sets: after.n === before.n ? String(ex.sets) : setsFromRounds(ex, after.n),
            reps_or_time: formatDose({ ...dose, value: after.value }),
            isCapped: after.n * after.value < lifted.n * lifted.value,
            isLifted: after.n * after.value > before.n * before.value
        };
    }

    /** Dawka starego ćwiczenia przeniesiona na zamiennik: sekundy na powtórzenia i odwrotnie, do maksimum z bazy. */
    function convertDose(repsOrTime, newEx, secondsPerRep = 6) {
        const max = {
            sec: Number(field(newEx, 'maxDuration', 'max_recommended_duration')) || 0,
            reps: Number(field(newEx, 'maxReps', 'max_recommended_reps')) || 0
        };
        if (UNLIMITED_CATEGORIES.has(String(field(newEx, 'categoryId', 'category_id') || '').toLowerCase())) {
            return `${max.sec ? Math.max(60, Math.min(max.sec, 120)) : 60} s`;
        }
        const dose = parseDose(repsOrTime);
        if (!dose) return repsOrTime;
        const converted = { ...dose, perSide: isOneSided({ ...newEx, reps_or_time: '' }) };
        if (dose.unit === 'sec' && max.reps > 0 && max.sec === 0) {
            Object.assign(converted, { unit: 'reps', value: Math.max(5, Math.round(dose.value / secondsPerRep)) });
        } else if (dose.unit === 'reps' && max.sec > 0 && max.reps === 0) {
            Object.assign(converted, { unit: 'sec', value: Math.max(15, Math.round(dose.value * secondsPerRep / 5) * 5) });
        }
        if (max[converted.unit] > 0) converted.value = Math.min(converted.value, max[converted.unit]);
        return formatDose(converted);
    }

    /** Serie i dawka zamiennika wstawianego w miejsce oldEx (jeszcze bez limitów zamiennika). */
    function replaceDose(oldEx, newEx, secondsPerRep) {
        const replacement = { ...newEx, reps_or_time: convertDose(oldEx.reps_or_time, newEx, secondsPerRep) };
        const rounds = roundsOf(oldEx);
        const isNewlyOneSided = isOneSided(replacement) && !isOneSided(oldEx);
        return {
            sets: setsFromRounds(replacement, isNewlyOneSided ? Math.min(rounds, MAX_ROUNDS_PER_SIDE) : rounds),
            reps_or_time: replacement.reps_or_time
        };
    }

    function exceedsCeiling(ex, limits) {
        const dose = parseDose(ex.reps_or_time);
        const ceiling = dose && isLimitable(ex) ? limits?.[dose.unit]?.ceiling : null;
        return Boolean(ceiling) && !fitsUnder(roundsOf(ex), dose.value, ceiling);
    }

    // --- Wykonany trening ---

    const sumOf = (values) => values.reduce((sum, value) => sum + value, 0);
    const sideOf = (log) => (/\((Lewa|Prawa)\)/i.exec(log.name || '')?.[1] || 'both').toLowerCase();

    /** To samo ćwiczenie w dwóch częściach treningu: numer serii zaczyna się od nowa. */
    function splitOccurrences(logs) {
        const occurrences = [];
        const lastSet = new Map();
        logs.forEach((log) => {
            const side = sideOf(log);
            const current = Number(log.currentSet) || 1;
            if (occurrences.length === 0 || (lastSet.has(side) && current <= lastSet.get(side))) {
                occurrences.push([]);
                lastSet.clear();
            }
            lastSet.set(side, current);
            occurrences[occurrences.length - 1].push(log);
        });
        return occurrences;
    }

    function describeOccurrence(logs) {
        const dose = parseDose(logs[0].reps_or_time);
        if (!dose) return null;
        const planned = Math.max(1, Number(logs[0].totalSets) || 1);
        const sides = new Map();
        logs.forEach((log) => {
            const side = sideOf(log);
            if (!sides.has(side)) sides.set(side, []);
            if (log.status === 'completed') sides.get(side).push(Number(log.duration) || 0);
        });
        // Strona pominięta w całości nie mówi nic o wytrzymałości, więc liczy się druga.
        const weakerSide = (toValue) => [...sides.values()].filter((seconds) => seconds.length > 0)
            .map((seconds) => seconds.map(toValue)).sort((a, b) => sumOf(a) - sumOf(b))[0] || [];
        const isTimed = dose.unit === 'sec';
        return {
            unit: dose.unit, value: dose.value, n: planned,
            performed: weakerSide((seconds) => (isTimed && seconds >= MIN_MEASURED_SECONDS ? Math.min(seconds, dose.value) : dose.value)),
            // Przypadkowe kliknięcie (także 0 s) nie obniża sufitu, ale nie jest też dowodem, że seria się udała.
            proven: weakerSide((seconds) => (isTimed ? Math.min(seconds, dose.value) : dose.value)),
            isComplete: [...sides.values()].every((seconds) => seconds.length >= planned),
            wasCapped: logs.some((log) => log.limitedByCeiling === true)
        };
    }

    /** Wykonana dawka ćwiczenia w treningu; przy dwóch wystąpieniach liczy się cięższe. */
    function describePerformance(logs) {
        const described = splitOccurrences(logs).map(describeOccurrence).filter((item) => item && item.performed.length > 0);
        return described.sort((a, b) => b.n * b.value - a.n * a.value)[0] || null;
    }

    function isSuccessfulUnder(performance, ceiling) {
        const planned = performance.n * performance.value;
        return Boolean(ceiling) && performance.isComplete && sumOf(performance.proven) >= SUCCESS_SHARE * planned && fitsUnder(performance.n, performance.value, ceiling)
            && (performance.wasCapped || planned >= SUCCESS_SHARE * ceiling.total);
    }

    /** Dawka potwierdzona oceną „za łatwe”: z planu, a przy wyraźnie skróconych seriach ta wykonana. Null, gdy nie ma czego potwierdzić. */
    function provenDose({ unit, value, n, proven }) {
        const sets = Math.min(n, proven.length);
        const total = sumOf(proven);
        if (total >= SUCCESS_SHARE * proven.length * value) return { sets, value };
        const average = total / proven.length;
        const shorter = roundDown(average, stepFor(unit, average));
        return shorter >= MINIMUM[unit] ? { sets, value: shorter } : null;
    }

    return {
        SUCCESSES_TO_RAISE, MINIMUM,
        parseDose, formatDose, roundsOf, setsFromRounds, isLimitable, stepFor,
        fitUnderCeiling, liftToFloor, raiseCeiling, ceilingAfterHard, fitsUnder,
        foldEvents, hasLimits, isFloorActive, applyLimits, convertDose, replaceDose, exceedsCeiling,
        describePerformance, isSuccessfulUnder, provenDose
    };
})();

if (typeof globalThis !== 'undefined') {
    globalThis.__DoseLimitsCore = DoseLimitsCore;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = DoseLimitsCore;
}
