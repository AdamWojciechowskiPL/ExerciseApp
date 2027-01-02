// ExerciseApp/ui/screens/libraryFilters.js
// Atlas: partie ciała, zakładki, filtry i kolejność ćwiczeń. Bez dostępu do DOM.
import { state } from '../../state.js';
import { hasDoseLimits } from '../../doseLimits.js';
import '../../shared/exercise-dictionary.js';
import { formatEquipmentList, getEquipmentLabel, getUniqueEquipment } from '../equipmentLabels.js';

const { category_id: CATEGORY_LABELS, goal_tags: GOAL_LABELS } = globalThis.__ExerciseDictionary.OPTIONS;
const MAT = 'exercise mat';
const LEVELS = ['1', '2', '3', '4', '5'];

const AREAS = [
    { id: 'core', label: 'Tułów', categories: ['core_anti_extension', 'core_anti_flexion', 'core_anti_lateral_flexion', 'core_anti_rotation', 'core_stability'] },
    { id: 'hips', label: 'Biodra i pośladki', categories: ['glute_activation', 'hip_extension', 'hip_flexor_stretch', 'hip_mobility'] },
    { id: 'knees', label: 'Kolana', categories: ['eccentric_control', 'knee_stability', 'patellofemoral_control', 'terminal_knee_extension', 'vmo_activation'] },
    { id: 'feet', label: 'Łydki i stopy', categories: ['ankle_mobility', 'calves'] },
    { id: 'spine', label: 'Kręgosłup: mobilność', categories: ['lumbar_extension_mobility', 'spine_mobility', 'thoracic_mobility'] },
    { id: 'neck', label: 'Szyja i łopatki', categories: ['cervical_motor_control', 'scapular_stability'] },
    { id: 'nerves', label: 'Nerwy', categories: ['nerve_flossing'] },
    { id: 'breathing', label: 'Oddech i rozluźnianie', categories: ['breathing', 'muscle_relaxation'] },
    { id: 'conditioning', label: 'Kondycja i równowaga', categories: ['balance_proprioception', 'conditioning_low_impact'] }
];
const OTHER_AREA = { id: 'other', label: 'Pozostałe', categories: [] };

export const isFavorite = (id) => (state.userPreferences[id]?.score || 0) > 0;
export const isHidden = (id) => (state.blacklist || []).includes(id);
const isForMe = (ex) => ex.isAllowed !== false && !isHidden(ex.id);

/** Zamiana wariantu, w której bierze udział ćwiczenie: { role: 'replaced' | 'replacement', otherId } albo null. */
export function findVariantSwap(id) {
    const overrides = state.overrides || {};
    if (overrides[id]) return { role: 'replaced', otherId: overrides[id] };
    const sourceId = Object.keys(overrides).find((key) => overrides[key] === id);
    return sourceId ? { role: 'replacement', otherId: sourceId } : null;
}

export const SCOPES = [
    { id: 'mine', label: 'Dla mnie', check: isForMe },
    { id: 'all', label: 'Wszystkie', check: () => true },
    { id: 'hidden', label: 'Ukryte', check: (ex) => isHidden(ex.id) }
];

const isBare = (ex) => getUniqueEquipment([ex]).every((name) => name === MAT);

/** Wewnątrz grupy wystarczy jeden pasujący wybór, z wyjątkiem „Pokaż tylko”, gdzie muszą pasować wszystkie. Grupy się łączą. */
const MATCHERS = {
    only: (ex, chosen) => chosen.every((id) => ({ favorites: isFavorite(ex.id), limited: hasDoseLimits(ex.id), swapped: findVariantSwap(ex.id) !== null })[id]),
    equipment: (ex, chosen) => chosen.some((id) => (id === 'bare' ? isBare(ex) : getUniqueEquipment([ex]).includes(id))),
    level: (ex, chosen) => chosen.includes(String(ex.difficultyLevel || 1)),
    goal: (ex, chosen) => (ex.goalTags || []).some((tag) => chosen.includes(tag))
};

const byName = (a, b) => a.name.localeCompare(b.name, 'pl');
const levelOf = (ex) => ex.difficultyLevel || 1;
const SORTS = {
    name: byName,
    easiest: (a, b) => levelOf(a) - levelOf(b) || byName(a, b),
    hardest: (a, b) => levelOf(b) - levelOf(a) || byName(a, b)
};

export const emptyFilters = () => ({ only: [], equipment: [], level: [], goal: [] });
export const countFilters = (filters) => Object.values(filters).flat().length;

const allExercises = () => Object.entries(state.exerciseLibrary).map(([id, data]) => ({ id, ...data }));

/** Grupy i opcje panelu filtrów. Sprzęt od najczęściej używanego. */
export function listFilterGroups() {
    const exercises = allExercises();
    const usage = (name) => exercises.filter((ex) => getUniqueEquipment([ex]).includes(name)).length;
    const equipment = getUniqueEquipment(exercises).filter((name) => name !== MAT)
        .map((id) => ({ id, label: getEquipmentLabel(id), count: usage(id) })).sort((a, b) => b.count - a.count);
    return [
        { id: 'only', label: 'Pokaż tylko', options: [{ id: 'favorites', label: 'Ulubione' }, { id: 'limited', label: 'Z limitem' }, { id: 'swapped', label: 'Z zamianą' }] },
        { id: 'equipment', label: 'Sprzęt', options: [{ id: 'bare', label: 'Bez sprzętu lub z matą' }, ...equipment] },
        { id: 'level', label: 'Trudność', options: LEVELS.map((id) => ({ id, label: id })) },
        { id: 'goal', label: 'Cel', options: Object.entries(GOAL_LABELS).map(([id, label]) => ({ id, label })) }
    ];
}

export const SORT_OPTIONS = [{ id: 'name', label: 'A–Z' }, { id: 'easiest', label: 'Najłatwiejsze' }, { id: 'hardest', label: 'Najtrudniejsze' }];

export const getCategoryLabel = (categoryId) => CATEGORY_LABELS[categoryId] || String(categoryId || '').replace(/_/g, ' ');
export const getArea = (ex) => AREAS.find(({ categories }) => categories.includes(ex.categoryId)) || OTHER_AREA;

/** Bez wielkości liter i polskich znaków: „lydki” znajduje „Łydki”. */
const normalize = (text) => String(text || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function matchesSearch(ex, search) {
    const haystack = normalize([ex.name, getCategoryLabel(ex.categoryId), ex.categoryId, getArea(ex).label, formatEquipmentList([ex], '')].join(' '));
    return normalize(search).split(/\s+/).every((word) => haystack.includes(word));
}

export function findExercises({ scope, search, filters }) {
    const { check } = SCOPES.find(({ id }) => id === scope);
    return allExercises().filter((ex) => check(ex) && matchesSearch(ex, search)
        && Object.entries(filters).every(([group, chosen]) => chosen.length === 0 || MATCHERS[group](ex, chosen)));
}

/** [{ id, label, exercises }] w stałej kolejności, bez pustych grup. Ćwiczenia niedostępne dla użytkownika na końcu grupy. */
export function groupExercises(exercises, sortBy) {
    const compare = (a, b) => Number(isForMe(b)) - Number(isForMe(a)) || SORTS[sortBy](a, b);
    return [...AREAS, OTHER_AREA]
        .map((area) => ({ id: area.id, label: area.label, exercises: exercises.filter((ex) => getArea(ex) === area).sort(compare) }))
        .filter((group) => group.exercises.length > 0);
}
