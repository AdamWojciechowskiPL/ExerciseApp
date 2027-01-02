// ExerciseApp/ui/equipmentLabels.js
// Baza przechowuje nazwy sprzętu po angielsku; użytkownik widzi polskie.
import '../shared/exercise-dictionary.js';

const EQUIPMENT_LABELS = Object.fromEntries(Object.entries(globalThis.__ExerciseDictionary.OPTIONS.equipment)
    .map(([name, label]) => [name.toLowerCase(), label]));
const ALIASES = { mata: 'exercise mat', mat: 'exercise mat' };
const NO_EQUIPMENT = new Set(['', 'none', 'brak', 'brak sprzętu', 'masa własna', 'bodyweight']);

export const normalizeEquipment = (name) => {
    const key = String(name || '').trim().toLowerCase();
    return ALIASES[key] || key;
};

const toList = (equipment) => (Array.isArray(equipment) ? equipment : String(equipment || '').split(','))
    .map(normalizeEquipment)
    .filter((name) => !NO_EQUIPMENT.has(name));

export const getEquipmentLabel = (name) => {
    const key = normalizeEquipment(name);
    return EQUIPMENT_LABELS[key] || key.charAt(0).toUpperCase() + key.slice(1);
};

export const getUniqueEquipment = (exercises) => [...new Set(exercises.flatMap((ex) => toList(ex.equipment)))]
    .sort((a, b) => getEquipmentLabel(a).localeCompare(getEquipmentLabel(b), 'pl'));

export const formatEquipmentList = (exercises, emptyLabel = 'Bez sprzętu') =>
    getUniqueEquipment(exercises).map(getEquipmentLabel).join(', ') || emptyLabel;
