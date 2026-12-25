// ExerciseApp/ui/equipmentLabels.js
// Baza przechowuje nazwy sprzętu po angielsku; użytkownik widzi polskie.
const EQUIPMENT_LABELS = {
    'exercise mat': 'Mata',
    chair: 'Krzesło',
    wall: 'Ściana',
    step: 'Stopień / podest',
    'resistance band': 'Guma oporowa',
    dumbbells: 'Hantle',
    kettlebells: 'Kettlebell',
    barbell: 'Sztanga',
    'mini band': 'Mini band (krótka guma)',
    'ab wheel': 'Kółko do brzucha',
    bed: 'Łóżko',
    'foam roller': 'Wałek (roller)',
    'cable machine': 'Wyciąg',
    'pull-up bar': 'Drążek',
    dowel: 'Kij',
    towel: 'Ręcznik',
    bench: 'Ławka',
    pillow: 'Poduszka',
    desk: 'Biurko',
    'landmine attachment': 'Uchwyt landmine',
    table: 'Stół',
    'wobble board': 'Deska balansowa'
};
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
