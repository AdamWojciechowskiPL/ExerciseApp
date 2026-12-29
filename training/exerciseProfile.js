// Co i jak trenuje ćwiczenie: obszar ciała i rodzaj pracy do pokazania na pasku postępu.
// Podział wynika z kategorii; ćwiczenie w bazie nie ma listy mięśni.

const STRENGTH = 'Siła';
const STABILITY = 'Stabilizacja';
const MOBILITY = 'Mobilność';
const STRETCH = 'Rozciąganie';
const CALM = 'Rozluźnienie';

const profile = (label, zones, kind) => ({ label, zones, kind });
const ALL_ZONES = ['head', 'upper', 'trunk', 'hips', 'thighs', 'shins'];

const PROFILE_BY_CATEGORY = {
    core_anti_extension: profile('Brzuch i tułów', ['trunk'], STABILITY),
    core_anti_flexion: profile('Brzuch i tułów', ['trunk'], STABILITY),
    core_anti_rotation: profile('Brzuch i tułów', ['trunk'], STABILITY),
    core_anti_lateral_flexion: profile('Brzuch i tułów', ['trunk'], STABILITY),
    core_stability: profile('Brzuch i tułów', ['trunk'], STABILITY),
    glute_activation: profile('Pośladki i biodra', ['hips'], STRENGTH),
    hip_extension: profile('Pośladki i biodra', ['hips'], STRENGTH),
    knee_stability: profile('Uda i kolana', ['thighs'], STRENGTH),
    patellofemoral_control: profile('Uda i kolana', ['thighs'], STRENGTH),
    vmo_activation: profile('Uda i kolana', ['thighs'], STRENGTH),
    eccentric_control: profile('Uda i kolana', ['thighs'], STRENGTH),
    terminal_knee_extension: profile('Uda i kolana', ['thighs'], STRENGTH),
    calves: profile('Łydki', ['shins'], STRENGTH),
    scapular_stability: profile('Barki i łopatki', ['upper'], STRENGTH),
    cervical_motor_control: profile('Szyja', ['head'], STABILITY),
    balance_proprioception: profile('Nogi', ['thighs', 'shins'], 'Równowaga'),
    ankle_mobility: profile('Stopy i kostki', ['shins'], MOBILITY),
    hip_mobility: profile('Biodra', ['hips'], MOBILITY),
    hip_flexor_stretch: profile('Biodra', ['hips'], STRETCH),
    spine_mobility: profile('Kręgosłup', ['upper', 'trunk'], MOBILITY),
    lumbar_extension_mobility: profile('Dolne plecy', ['trunk'], MOBILITY),
    lumbar_rotation_mobility: profile('Dolne plecy', ['trunk'], MOBILITY),
    thoracic_mobility: profile('Górne plecy', ['upper'], MOBILITY),
    nerve_flossing: profile('Nerwy nóg', ['hips', 'thighs', 'shins'], MOBILITY),
    conditioning_low_impact: profile('Całe ciało', ALL_ZONES, 'Kondycja'),
    breathing: profile('Oddech', ['upper', 'trunk'], CALM),
    muscle_relaxation: profile('Całe ciało', ALL_ZONES, CALM)
};

const UNKNOWN_PROFILE = profile('Całe ciało', ALL_ZONES, '');

export function getExerciseProfile(exercise) {
    const category = String(exercise?.categoryId || exercise?.category_id || '').toLowerCase();
    const base = PROFILE_BY_CATEGORY[category] || UNKNOWN_PROFILE;
    // Np. kategoria „łydki” łączy wspięcia z rozciąganiem; rozróżnia je dopiero identyfikator ćwiczenia.
    const isStretch = /stretch/i.test(String(exercise?.exerciseId || exercise?.id || ''));
    return isStretch ? { ...base, kind: STRETCH } : base;
}

const FIGURE_PARTS = {
    head: '<circle cx="12" cy="4" r="3.6"/>',
    upper: '<path d="M7 9h10a3 3 0 0 1 3 3v9.4a1.3 1.3 0 0 1-2.6 0V13.5h-.6V16H7.2v-2.5h-.6v7.9a1.3 1.3 0 0 1-2.6 0V12a3 3 0 0 1 3-3z"/>',
    trunk: '<path d="M7.2 17h9.6v4.6H7.2z"/>',
    hips: '<path d="M7.2 22.6h9.6v3.6H7.2z"/>',
    thighs: '<path d="M7.2 27.2h4.2v5.2H7.2zM12.6 27.2h4.2v5.2h-4.2z"/>',
    shins: '<path d="M7.2 33.4h4.2V39.5H7.2zM12.6 33.4h4.2V39.5h-4.2z"/>'
};

/** Sylwetka z podświetlonymi obszarami ciała. */
export function bodyFigureSvg(zones) {
    const parts = Object.entries(FIGURE_PARTS)
        .map(([zone, shape]) => `<g class="body-zone${zones.includes(zone) ? ' is-trained' : ''}">${shape}</g>`)
        .join('');
    return `<svg class="body-figure" viewBox="3 0 18 40" aria-hidden="true">${parts}</svg>`;
}
