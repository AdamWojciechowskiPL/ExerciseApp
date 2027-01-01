// ExerciseApp/netlify/functions/generate-plan/day-intensity.js
'use strict';

/**
 * Dni lekkie i mocne. Czas treningu się nie zmienia, więc o obciążeniu decyduje dobór ćwiczeń:
 * generator układa kilka wersji dnia i bierze tę, która jest najbliżej celu.
 * Każda wersja przechodzi te same reguły bezpieczeństwa. Opis: docs/obciazenie-treningu.md
 */

const { exerciseEffort, plannedLoad } = require('../../../shared/training-load-core.js');

const DRAFTS_PER_DAY = 10;
const LIGHT_WAVE_BELOW = 0.9;
const HARD_WAVE_ABOVE = 1.1;
const LIGHT_LOAD_TARGET = 0.78;
const HARD_LOAD_TARGET = 1.22;
const LABEL_MARGIN = 0.12; // jak TYPICAL_MARGIN w training/trainingLoad.js

function sessionLoad(session, { preferencesMap, paceMap, userData }) {
    const options = { pace: paceMap || {}, defaultSecondsPerRep: Number(userData?.secondsPerRep) || undefined };
    return [...session.warmup, ...session.main, ...session.cooldown].reduce(
        (sum, ex) => sum + plannedLoad(ex, exerciseEffort(ex, preferencesMap?.[ex.id]?.difficultyRating), options), 0
    );
}

/** Mocny dzień tylko wtedy, gdy wolno zwiększyć obciążenie; inaczej zostaje zwykły. */
function forWave(wave, canPush) {
    if (wave > 1 && !canPush) return { wave: 1, loadTarget: 1, label: '', level: 'normal' };
    if (wave > HARD_WAVE_ABOVE) return { wave, loadTarget: HARD_LOAD_TARGET, label: ' (Mocny)', level: 'hard' };
    if (wave < LIGHT_WAVE_BELOW) return { wave, loadTarget: LIGHT_LOAD_TARGET, label: ' (Lekki)', level: 'light' };
    return { wave, loadTarget: 1, label: '', level: 'normal' };
}

const makeDrafts = (draft) => Array.from({ length: DRAFTS_PER_DAY }, draft);

function medianLoad(draft) {
    const loads = makeDrafts(draft).map((item) => item.load).sort((a, b) => a - b);
    const middle = Math.floor(loads.length / 2);
    return loads.length % 2 ? loads[middle] : (loads[middle - 1] + loads[middle]) / 2;
}

function pickDraft(draft, targetLoad) {
    const distance = (item) => Math.abs(item.load - targetLoad);
    return makeDrafts(draft).reduce((best, item) => (distance(item) < distance(best) ? item : best));
}

/** Nazwa mówi prawdę: gdy z dostępnych ćwiczeń nie da się ułożyć wyraźnie innego dnia, dopisku nie ma. */
function labelFor(intensity, load, referenceLoad) {
    if (!intensity.label || !referenceLoad) return '';
    return Math.abs(load / referenceLoad - 1) >= LABEL_MARGIN && (load < referenceLoad) === (intensity.loadTarget < 1)
        ? intensity.label
        : '';
}

module.exports = { DRAFTS_PER_DAY, LIGHT_WAVE_BELOW, sessionLoad, forWave, medianLoad, pickDraft, labelFor };
