// Co i jak trenuje ćwiczenie: obszar ciała (sylwetka) i rodzaj pracy (kolor) na pasku postępu.
// Podział wynika z kategorii; ćwiczenie w bazie nie ma listy mięśni.

const STRENGTH = 'Siła';
const STABILITY = 'Stabilizacja';
const MOBILITY = 'Mobilność';
const STRETCH = 'Rozciąganie';
const CALM = 'Rozluźnienie';
const BALANCE = 'Równowaga';
const CONDITIONING = 'Kondycja';

const profile = (zones, kind) => ({ zones, kind });
const ALL_ZONES = ['head', 'upper', 'trunk', 'hips', 'thighs', 'shins'];

const PROFILE_BY_CATEGORY = {
    core_anti_extension: profile(['trunk'], STABILITY),
    core_anti_flexion: profile(['trunk'], STABILITY),
    core_anti_rotation: profile(['trunk'], STABILITY),
    core_anti_lateral_flexion: profile(['trunk'], STABILITY),
    core_stability: profile(['trunk'], STABILITY),
    glute_activation: profile(['hips'], STRENGTH),
    hip_extension: profile(['hips'], STRENGTH),
    knee_stability: profile(['thighs'], STRENGTH),
    patellofemoral_control: profile(['thighs'], STRENGTH),
    vmo_activation: profile(['thighs'], STRENGTH),
    eccentric_control: profile(['thighs'], STRENGTH),
    terminal_knee_extension: profile(['thighs'], STRENGTH),
    calves: profile(['shins'], STRENGTH),
    scapular_stability: profile(['upper'], STRENGTH),
    cervical_motor_control: profile(['head'], STABILITY),
    balance_proprioception: profile(['thighs', 'shins'], BALANCE),
    ankle_mobility: profile(['shins'], MOBILITY),
    hip_mobility: profile(['hips'], MOBILITY),
    hip_flexor_stretch: profile(['hips'], STRETCH),
    spine_mobility: profile(['upper', 'trunk'], MOBILITY),
    lumbar_extension_mobility: profile(['trunk'], MOBILITY),
    lumbar_rotation_mobility: profile(['trunk'], MOBILITY),
    thoracic_mobility: profile(['upper'], MOBILITY),
    nerve_flossing: profile(['hips', 'thighs', 'shins'], MOBILITY),
    conditioning_low_impact: profile(ALL_ZONES, CONDITIONING),
    breathing: profile(['upper', 'trunk'], CALM),
    muscle_relaxation: profile(ALL_ZONES, CALM)
};

/** Rodzaje pracy pokazywane jednym kolorem; `id` to końcówka klasy `kind-…` w css/progress-bar.css. */
export const WORK_KINDS = [
    { id: 'strength', label: 'Siła', kinds: [STRENGTH] },
    { id: 'stability', label: 'Stabilizacja i równowaga', kinds: [STABILITY, BALANCE] },
    { id: 'mobility', label: 'Mobilność i rozciąganie', kinds: [MOBILITY, STRETCH] },
    { id: 'calm', label: 'Rozluźnienie i oddech', kinds: [CALM] },
    { id: 'conditioning', label: 'Kondycja', kinds: [CONDITIONING] }
];

export const workKindClass = (kind) => `kind-${WORK_KINDS.find((group) => group.kinds.includes(kind))?.id || 'other'}`;

const UNKNOWN_PROFILE = profile(ALL_ZONES, '');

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
