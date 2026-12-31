// ExerciseApp/netlify/functions/generate-plan/session-structure.js
'use strict';

/**
 * Układ sesji: co musi się w niej znaleźć, co wraca z poprzednich treningów, a co jest nowe.
 * Uzasadnienie i źródła: docs/dobor-cwiczen.md. Moduł zawęża wybór spośród ćwiczeń dopuszczonych
 * przez reguły bezpieczeństwa i nigdy nie dodaje ćwiczenia, które one odrzuciły.
 */

const { normalizeLowerSet, normalizeDiagnosisSet } = require('../_pain-taxonomy.js');
const { isPainful, isExplicitlyHard } = require('../_pain-monitoring.js');

const DAY_MS = 24 * 60 * 60 * 1000;
const PAIN_PAUSE_DAYS = 7; // ta sama wartość w clinicalContext.js
const FAMILIAR_MAX_AGE_DAYS = 21;
const ROTATION_AFTER_EXPOSURES = 8; // tyle sesji w 30 dniach, potem ćwiczenie ustępuje innym
const DISLIKED_SCORE = -30;

const WITHOUT_INDICATION_FACTOR = 0.25;
const SATURATED_FACTOR = 0.3;
const NEXT_DAY_FACTOR = 0.2;
const PROMOTED_FACTOR = 3;
const MOBILITY_IN_PAIN_FREE_MAIN_FACTOR = 0.3; // bez bólu część główna służy wzmacnianiu

const category = (ex) => String(ex.category_id || '').toLowerCase();
const hasAny = (set, values) => values.some((value) => set.has(value));

const BACK_LOCATIONS = ['low_back', 'lumbar', 'lumbar_general', 'si_joint'];
const NECK_LOCATIONS = ['neck', 'cervical'];
const UPPER_LOCATIONS = [...NECK_LOCATIONS, 'shoulder', 'thoracic'];
const FOOT_LOCATIONS = ['ankle', 'foot', 'calf'];
const LEG_LOCATIONS = ['knee', 'knee_anterior', 'patella', 'hip', 'thigh'];
const KNEE_DIAGNOSES = ['chondromalacia', 'meniscus_tear', 'acl_rehab', 'mcl_rehab', 'lcl_rehab', 'knee_oa', 'jumpers_knee'];

const LOWER_CATEGORIES = new Set([
    'glute_activation', 'hip_extension', 'knee_stability', 'patellofemoral_control',
    'vmo_activation', 'eccentric_control', 'terminal_knee_extension'
]);
const UPPER_CATEGORIES = new Set(['scapular_stability', 'thoracic_mobility', 'cervical_motor_control']);
const FOOT_CATEGORIES = new Set(['ankle_mobility', 'calves', 'balance_proprioception']);
const CALM_CATEGORIES = new Set(['breathing', 'muscle_relaxation']);

const PILLARS = {
    trunk: (ex) => category(ex).startsWith('core_'),
    lower: (ex) => LOWER_CATEGORIES.has(category(ex)),
    upper: (ex) => UPPER_CATEGORIES.has(category(ex)),
    foot: (ex) => FOOT_CATEGORIES.has(category(ex)),
    conditioning: (ex) => category(ex).startsWith('conditioning'),
    mobility: (ex) => category(ex).endsWith('_mobility') || category(ex).endsWith('_stretch'),
    calm: (ex) => CALM_CATEGORIES.has(category(ex))
};
const isGentle = (ex) => (ex.difficulty_level || 1) <= 1 && (ex.spine_load_level || 'low') === 'low';
PILLARS.activation = (ex) => (PILLARS.trunk(ex) || PILLARS.lower(ex) || PILLARS.upper(ex)) && isGentle(ex);
PILLARS.settle = (ex) => PILLARS.mobility(ex) || PILLARS.calm(ex);

// ---------------------------------------------------------------------------
// Wskazania
// ---------------------------------------------------------------------------

// Wszystkie ślizgi w bazie dotyczą nerwów nogi, więc ból szyi z mrowieniem ręki nie jest wskazaniem.
function hasLegNerveSymptoms(userData) {
    const locations = normalizeLowerSet(userData?.pain_locations);
    if (locations.has('sciatica')) return true;
    return hasAny(locations, BACK_LOCATIONS) && hasAny(normalizeLowerSet(userData?.pain_character), ['radiating', 'numbness', 'burning']);
}

/** 0 = bez wskazania nie proponujemy; 1 = zwykła waga; pośrednie = rzadko, jako uzupełnienie. */
function indicationFactor(ex, userData) {
    const cat = category(ex);
    const locations = normalizeLowerSet(userData?.pain_locations);
    const concerns = new Set([...locations, ...normalizeLowerSet(userData?.focus_locations)]);

    if (cat === 'nerve_flossing') {
        if (!hasLegNerveSymptoms(userData)) return 0;
        const isSciatic = (ex.pain_relief_zones || []).includes('sciatica');
        return locations.has('sciatica') && !isSciatic ? 0 : 1;
    }
    if (cat === 'cervical_motor_control') return hasAny(concerns, NECK_LOCATIONS) ? 1 : WITHOUT_INDICATION_FACTOR;
    if (cat === 'ankle_mobility') return hasAny(concerns, FOOT_LOCATIONS) ? 1 : WITHOUT_INDICATION_FACTOR;
    if (cat === 'terminal_knee_extension') {
        const hasKneeProblem = hasAny(concerns, ['knee', 'knee_anterior', 'patella'])
            || hasAny(normalizeDiagnosisSet(userData?.medical_diagnosis), KNEE_DIAGNOSES);
        return hasKneeProblem ? 1 : WITHOUT_INDICATION_FACTOR;
    }
    return 1;
}

// ---------------------------------------------------------------------------
// Awans i cofnięcie wariantu (AMPS)
// ---------------------------------------------------------------------------

const REPLACING_TYPES = new Set(['evolution', 'devolution']);
const timeOf = (override) => new Date(override.updated_at || 0).getTime() || 0;

// Para A→B i B→A powstaje, gdy awans okazał się za trudny. Wygrywa nowszy wpis, a przy braku dat łatwiejszy wariant.
function isOverruled(override, overridesByOriginal) {
    const reverse = overridesByOriginal.get(override.replacement_exercise_id);
    if (!reverse || !REPLACING_TYPES.has(reverse.adjustment_type) || reverse.replacement_exercise_id !== override.original_exercise_id) return false;
    if (timeOf(reverse) !== timeOf(override)) return timeOf(reverse) > timeOf(override);
    return reverse.adjustment_type === 'devolution' && override.adjustment_type !== 'devolution';
}

/**
 * Usuwa z puli ćwiczenia zastąpione innym wariantem. Zamiana działa tylko wtedy, gdy nowy wariant jest w puli
 * (sprzęt, reguły kliniczne) i pozwala na niego faza (isUsable); inaczej zostaje dotychczasowe ćwiczenie.
 */
function applyProgressions(candidates, overridesByOriginal, isUsable = () => true) {
    const promoted = new Map();
    if (!overridesByOriginal || overridesByOriginal.size === 0) return { candidates, promoted };
    const usable = new Map(candidates.filter(isUsable).map((ex) => [ex.id, ex]));

    const nextOf = (id) => {
        const override = overridesByOriginal.get(id);
        if (!override || !REPLACING_TYPES.has(override.adjustment_type) || isOverruled(override, overridesByOriginal)) return null;
        return usable.has(override.replacement_exercise_id) ? override : null;
    };

    const kept = candidates.filter((ex) => {
        const visited = new Set([ex.id]);
        let last = null;
        for (let step = nextOf(ex.id); step; step = nextOf(step.replacement_exercise_id)) {
            if (visited.has(step.replacement_exercise_id)) return true; // pętla w danych: nie ruszamy ćwiczenia
            visited.add(step.replacement_exercise_id);
            last = step;
        }
        if (!last) return true;
        promoted.set(last.replacement_exercise_id, last.adjustment_type);
        return false;
    });
    return { candidates: kept, promoted };
}

// ---------------------------------------------------------------------------
// Historia: powrót znanych ćwiczeń, przerwy i rotacja
// ---------------------------------------------------------------------------

const toDayNumber = (date) => Math.floor(new Date(date).getTime() / DAY_MS);

/** Łączy wykonane treningi z tymi, które są już w układanym planie. */
function describeExposure(ex, state) {
    const history = state.historyMap?.[ex.id];
    const today = state.dayNumber;
    const plannedDay = state.lastPlannedDay?.get(ex.id);
    const historyAge = history?.date && today !== undefined ? today - toDayNumber(history.date) : Infinity;
    const plannedAge = plannedDay !== undefined ? today - plannedDay : Infinity;
    return {
        daysSince: Math.max(0, Math.min(historyAge, plannedAge)),
        count: (history?.exposures || 0) + (state.weeklyUsage?.get(ex.id) || 0),
        isPausedForPain: isPainful(history) && historyAge < PAIN_PAUSE_DAYS,
        wasHard: isExplicitlyHard(history)
    };
}

function isDemanding(ex) {
    return (ex.difficulty_level || 1) >= 3
        || ['medium', 'high'].includes(ex.spine_load_level)
        || ex.knee_load_level === 'high' || ex.shoulderLoadLevel === 'high';
}

function isFamiliar(ex, state) {
    if (state.promoted?.has(ex.id)) return true;
    const exposure = describeExposure(ex, state);
    const preference = state.preferencesMap?.[ex.id] || {};
    return exposure.count > 0 && exposure.count < ROTATION_AFTER_EXPOSURES
        && exposure.daysSince >= 2 && exposure.daysSince <= FAMILIAR_MAX_AGE_DAYS
        && !exposure.wasHard
        && Number(preference.difficultyRating) !== 1
        && (preference.score || 0) > DISLIKED_SCORE;
}

const isNew = (ex, state) => describeExposure(ex, state).count === 0 && !state.promoted?.has(ex.id);

/** Mnożnik do wyniku punktowego, wspólny dla wszystkich miejsc w sesji. */
function structureFactor(ex, section, userData, state) {
    const exposure = describeExposure(ex, state);
    if (exposure.isPausedForPain) return 0;
    let factor = indicationFactor(ex, userData);
    if (exposure.daysSince <= 1 && isDemanding(ex)) factor *= NEXT_DAY_FACTOR;
    if (section === 'main') {
        const isPainFree = normalizeLowerSet(userData?.pain_locations).size === 0;
        if (isPainFree && PILLARS.mobility(ex)) factor *= MOBILITY_IN_PAIN_FREE_MAIN_FACTOR;
        if (state.promoted?.has(ex.id)) factor *= PROMOTED_FACTOR;
        else if (exposure.count >= ROTATION_AFTER_EXPOSURES) factor *= SATURATED_FACTOR;
    }
    return factor;
}

// ---------------------------------------------------------------------------
// Miejsca w sesji
// ---------------------------------------------------------------------------

function mainPillars(userData, { includeUpper }) {
    const locations = normalizeLowerSet(userData?.pain_locations);
    const wantsConditioning = String(userData?.primary_goal || '').toLowerCase() === 'fat_loss'
        || normalizeLowerSet(userData?.session_component_weights).has('conditioning');
    const pillars = [];
    if (hasAny(locations, UPPER_LOCATIONS)) pillars.push('upper');
    if (hasAny(locations, FOOT_LOCATIONS)) pillars.push('foot');
    if (hasAny(locations, LEG_LOCATIONS)) pillars.push('lower');
    pillars.push('trunk', 'lower');
    if (wantsConditioning) pillars.push('conditioning');
    if (includeUpper) pillars.push('upper');
    return [...new Set(pillars)];
}

/**
 * Lista miejsc w danej części sesji. Nowe ćwiczenie dostaje najwyżej jedno miejsce,
 * a przy silnym lub nasilonym bólu i w lżejszych fazach żadnego.
 */
function planSlots(section, count, userData, { sessionIndex = 0, allowNovelty = true } = {}) {
    if (section === 'warmup') return Array.from({ length: count }, (_, i) => ({ pillar: i === count - 1 && count > 1 ? 'activation' : 'settle' }));
    if (section === 'cooldown') return Array.from({ length: count }, (_, i) => ({ pillar: count === 1 ? 'settle' : (i === count - 1 ? 'calm' : 'mobility') }));

    const hasPain = normalizeLowerSet(userData?.pain_locations).size > 0;
    const pillars = mainPillars(userData, { includeUpper: !hasPain || count >= 5 });
    if (pillars.length > count) {
        // Za mało miejsc: najważniejszy obszar zawsze, pozostałe na zmianę między sesjami.
        const rest = pillars.slice(1);
        const rotated = rest.map((_, i) => rest[(i + sessionIndex * (count - 1)) % rest.length]);
        return [pillars[0], ...rotated].slice(0, count).map((pillar) => ({ pillar, preferFamiliar: true }));
    }
    const slots = pillars.map((pillar) => ({ pillar, preferFamiliar: true }));
    const hasNoveltySlot = allowNovelty && slots.length < count;
    while (slots.length < count - (hasNoveltySlot ? 1 : 0)) slots.push({ preferFamiliar: true });
    if (hasNoveltySlot) slots.push({ preferNew: true });
    return slots;
}

/** Kolejne, coraz szersze zawężenia puli dla miejsca; ostatnie dopuszcza wszystko. */
function slotFilters(slot, state) {
    const inPillar = slot.pillar ? PILLARS[slot.pillar] : () => true;
    const filters = [];
    if (slot.preferFamiliar) filters.push((ex) => inPillar(ex) && isFamiliar(ex, state));
    if (slot.preferNew) filters.push((ex) => inPillar(ex) && isNew(ex, state));
    if (slot.pillar) filters.push(inPillar);
    filters.push(() => true);
    return filters;
}

function selectionReason(ex, state) {
    const promotion = state.promoted?.get(ex.id);
    if (promotion) return promotion === 'evolution' ? 'progression' : 'easier_variant';
    if (Object.keys(state.historyMap || {}).length === 0) return null;
    const { count } = describeExposure(ex, state);
    return count === 0 ? 'new' : 'familiar';
}

// ---------------------------------------------------------------------------
// Kolejność w części głównej
// ---------------------------------------------------------------------------

const LOAD_POINTS = { low: 0, medium: 1, high: 2 };
const demandOf = (ex) => (ex.difficulty_level || 1) * 2 + (LOAD_POINTS[ex.spine_load_level] || 0) + (LOAD_POINTS[ex.knee_load_level] || 0);

/**
 * Najtrudniejsze ćwiczenia na początku, gdy uwaga i siła są największe; potem coraz lżej.
 * Kondycja zamyka część główną. Lubiane ćwiczenie trafia na koniec, o ile nie jest najtrudniejsze w sesji.
 */
function orderMain(exercises, preferencesMap = {}) {
    const sorted = exercises.map((ex, index) => ({ ex, index }))
        .sort((a, b) => (PILLARS.conditioning(a.ex) - PILLARS.conditioning(b.ex)) || (demandOf(b.ex) - demandOf(a.ex)) || (a.index - b.index))
        .map((item) => item.ex);
    if (sorted.length < 3) return sorted;
    const liked = sorted.slice(1)
        .filter((ex) => (preferencesMap[ex.id]?.score || 0) > 0 && demandOf(ex) < demandOf(sorted[0]))
        .sort((a, b) => preferencesMap[b.id].score - preferencesMap[a.id].score)[0];
    return liked ? [...sorted.filter((ex) => ex !== liked), liked] : sorted;
}

module.exports = {
    PILLARS,
    ROTATION_AFTER_EXPOSURES,
    toDayNumber,
    hasLegNerveSymptoms,
    indicationFactor,
    applyProgressions,
    isFamiliar,
    structureFactor,
    planSlots,
    slotFilters,
    selectionReason,
    orderMain
};
