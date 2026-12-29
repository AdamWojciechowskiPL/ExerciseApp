// ExerciseApp/shared/training-load-core.js
// Wspólny wzór obciążenia dla telefonu (wyświetlanie) i serwera (dobór dni lekkich i mocnych).
// Opis i wagi: docs/obciazenie-treningu.md

const TrainingLoadCore = (() => {
    const EFFORT_BY_DIFFICULTY = [2, 4, 6, 8, 9];
    const JOINT_LOAD_POINTS = { low: 0, medium: 0.75, high: 1.5 };
    const METABOLIC_POINTS = 1; // za każdy poziom intensywności metabolicznej powyżej 1
    const OWN_RATING_POINTS = 1; // „za trudne” podnosi, „za łatwe” obniża
    const CALM_CATEGORIES = new Set(['breathing', 'muscle_relaxation']);
    const NO_RESISTANCE_FACTOR = 0.6;

    const DEFAULT_SET_SECONDS = 30;
    const DEFAULT_REPS = 10;
    const DEFAULT_SECONDS_PER_REP = 6;
    const MIN_SECONDS_PER_REP = 2;

    // Serwer używa nazw z bazy (snake_case), telefon nazw z biblioteki (camelCase).
    const field = (ex, camel, snake) => ex?.[camel] ?? ex?.[snake];
    const idOf = (ex) => ex?.exerciseId || ex?.id;

    function isWithoutResistance(ex, category) {
        return category.endsWith('_mobility') || category.endsWith('_stretch') || category === 'nerve_flossing'
            || /stretch/i.test(String(idOf(ex) || ''));
    }

    /** Wysiłek ćwiczenia w skali 1–10. ownRating: -1 za łatwe, 1 za trudne. */
    function exerciseEffort(ex, ownRating = 0) {
        const category = String(field(ex, 'categoryId', 'category_id') || '').toLowerCase();
        if (CALM_CATEGORIES.has(category)) return 1;

        const level = Math.min(EFFORT_BY_DIFFICULTY.length, Math.max(1, parseInt(field(ex, 'difficultyLevel', 'difficulty_level'), 10) || 1));
        let effort = EFFORT_BY_DIFFICULTY[level - 1];
        effort += (Math.max(1, Number(field(ex, 'metabolicIntensity', 'metabolic_intensity')) || 1) - 1) * METABOLIC_POINTS;
        [
            field(ex, 'spineLoadLevel', 'spine_load_level'),
            field(ex, 'kneeLoadLevel', 'knee_load_level'),
            field(ex, 'shoulderLoadLevel', 'shoulder_load_level'),
            field(ex, 'impactLevel', 'impact_level')
        ].forEach((joint) => { effort += JOINT_LOAD_POINTS[joint] || 0; });
        if (isWithoutResistance(ex, category)) effort *= NO_RESISTANCE_FACTOR;

        effort += (Number(ownRating) || 0) * OWN_RATING_POINTS;
        return Math.min(10, Math.max(1, effort));
    }

    function secondsPerRep(ex, { pace = {}, defaultSecondsPerRep } = {}) {
        const measured = pace?.[idOf(ex)];
        if (measured) return measured;
        const tempo = String(ex.tempo_or_iso || '').match(/(\d+)-(\d+)-(\d+)/);
        if (tempo) return Math.max(MIN_SECONDS_PER_REP, tempo.slice(1).reduce((sum, part) => sum + Number(part), 0));
        return defaultSecondsPerRep || DEFAULT_SECONDS_PER_REP;
    }

    /** Czas pracy w jednej serii (na jedną stronę). */
    function setSeconds(ex, options) {
        const target = String(ex.reps_or_time || '').toLowerCase().replace(/\/str\.?|\s*stron.*/g, '').trim();
        const value = parseFloat(target.replace(',', '.'));
        if (target.includes('min')) return (value || 1) * 60;
        if (target.includes('s')) return value || DEFAULT_SET_SECONDS;
        return (value || DEFAULT_REPS) * secondsPerRep(ex, options);
    }

    /** Liczba serii do wykonania; przy ćwiczeniach na stronę tak samo jak w training/flatPlanGenerator.js. */
    function countSets(ex) {
        const sets = Math.max(1, parseInt(String(ex.sets).split('-').pop(), 10) || 1);
        const isOneSided = field(ex, 'isUnilateral', 'is_unilateral') || /\/str|stron/.test(String(ex.reps_or_time));
        return isOneSided ? Math.ceil(sets / 2) * 2 : sets;
    }

    const setLoad = (ex, effort, options) => (setSeconds(ex, options) / 60) * effort;
    const plannedLoad = (ex, effort, options) => countSets(ex) * setLoad(ex, effort, options);

    return { exerciseEffort, setLoad, plannedLoad };
})();

if (typeof globalThis !== 'undefined') {
    globalThis.__TrainingLoadCore = TrainingLoadCore;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = TrainingLoadCore;
}
