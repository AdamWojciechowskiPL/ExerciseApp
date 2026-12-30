import { state } from '../state.js';
import { getEquipmentLabel, getUniqueEquipment } from '../ui/equipmentLabels.js';

// Pozycja i sprzęt następnego ćwiczenia, żeby można było przygotować się zawczasu.
// Ikony: icons/sprite.svg (icon-pos-*, icon-eq-*). Telewizor pokazuje te same: receiver/receiver.js.

const POSITION_LABELS = {
    standing: 'Stojąco',
    sitting: 'Siedząco',
    kneeling: 'W klęku',
    half_kneeling: 'Klęk na jednym kolanie',
    quadruped: 'Na czworaka',
    supine: 'Na plecach',
    prone: 'Na brzuchu',
    side_lying: 'Na boku'
};

// Mata leży rozłożona przez cały trening, więc jej ikona niczego nie zapowiada.
const ALWAYS_READY = 'exercise mat';

const iconName = (value) => value.replace(/[^a-z]+/g, '-');
/** Lista { icon, label }: najpierw pozycja, potem każdy potrzebny sprzęt poza matą. */
export function getExerciseSetup(exercise) {
    if (!exercise) return [];
    const source = { ...exercise, ...state.exerciseLibrary[exercise.exerciseId || exercise.id] };
    const position = POSITION_LABELS[source.position]
        ? [{ icon: `icon-pos-${iconName(source.position)}`, label: POSITION_LABELS[source.position] }]
        : [];
    const equipment = getUniqueEquipment([source])
        .filter((name) => name !== ALWAYS_READY)
        .map((name) => ({ icon: `icon-eq-${iconName(name)}`, label: getEquipmentLabel(name) }));
    return [...position, ...equipment];
}

/** Same ikony, bez podpisów; nazwę zna czytnik ekranu. */
export function renderExerciseSetup(container, exercise) {
    if (!container) return;
    container.innerHTML = getExerciseSetup(exercise)
        .map(({ icon, label }) => `<svg role="img" aria-label="${label}"><use href="#${icon}"/></svg>`)
        .join('');
}
