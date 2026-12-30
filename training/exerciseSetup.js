import { state } from '../state.js';
import { getEquipmentLabel, getUniqueEquipment } from '../ui/equipmentLabels.js';

// Pozycja i sprzęt następnego ćwiczenia, żeby można było przygotować się zawczasu.
// Ikony: icons/sprite.svg (icon-pos-*, icon-eq-*).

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

const iconName = (value) => value.replace(/[^a-z]+/g, '-');
// „Stopień / podest” → „Stopień”, „Mini band (krótka guma)” → „Mini band”: na telefonie liczy się miejsce.
const shortLabel = (label) => label.split(/ [/(]/)[0];

/** Lista { icon, label }: najpierw pozycja, potem każdy potrzebny sprzęt. */
export function getExerciseSetup(exercise) {
    if (!exercise) return [];
    const source = { ...exercise, ...state.exerciseLibrary[exercise.exerciseId || exercise.id] };
    const position = POSITION_LABELS[source.position]
        ? [{ icon: `icon-pos-${iconName(source.position)}`, label: POSITION_LABELS[source.position] }]
        : [];
    const equipment = getUniqueEquipment([source])
        .map((name) => ({ icon: `icon-eq-${iconName(name)}`, label: shortLabel(getEquipmentLabel(name)) }));
    return [...position, ...equipment];
}

export function renderExerciseSetup(container, exercise) {
    if (!container) return;
    container.replaceChildren(...getExerciseSetup(exercise).map(({ icon, label }) => {
        const item = document.createElement('span');
        item.className = 'next-setup-item';
        item.innerHTML = `<svg aria-hidden="true"><use href="#${icon}"/></svg><span></span>`;
        item.lastElementChild.textContent = label;
        return item;
    }));
}
