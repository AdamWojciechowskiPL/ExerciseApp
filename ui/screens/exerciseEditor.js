// ExerciseApp/ui/screens/exerciseEditor.js
// Dodawanie, edycja i usuwanie ćwiczeń. Ekran tylko dla właściciela; uprawnienia i dane sprawdza serwer.
import { state } from '../../state.js';
import { screens } from '../../dom.js';
import { navigateTo, showLoader, hideLoader } from '../core.js';
import dataStore from '../../dataStore.js';
import '../../shared/exercise-dictionary.js';

const { FIELDS, OPTIONS, SECTIONS, findMissing, isEmpty } = globalThis.__ExerciseDictionary;
const PHASE_TEMPOS = ['tempo_control', 'tempo_mobility', 'tempo_capacity', 'tempo_strength', 'tempo_metabolic', 'tempo_rehab'];
const MEDIA_FIELDS = ['youtube_url', 'animation_svg', 'garmin_category', 'garmin_exercise'];
const MAX_SEGMENTS = 3;
const NO_CHOICE = '— wybierz —';
// Obie miary dawki mają w formularzu jedno wspólne pole.
const fieldOf = (key) => (key === 'max_recommended_duration' ? 'max_recommended_reps' : key);

let form = null;
let garminCatalog = null;
let controlCount = 0;

// --- BUDOWANIE ELEMENTÓW (bez innerHTML: wartości z bazy nigdy nie są kodem HTML) ---

function el(tag, props = {}, ...children) {
    const element = Object.assign(document.createElement(tag), props);
    element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
    return element;
}

function button(text, className, onClick) {
    const element = el('button', { type: 'button', className, textContent: text });
    element.addEventListener('click', onClick);
    return element;
}

function segments(label, options, selected, onSelect) {
    const buttons = options.map(({ value, text }) => {
        const option = button(text, 'segment', () => { onSelect(value); mark(value); });
        option.dataset.value = String(value);
        return option;
    });
    const mark = (value) => buttons.forEach((option) => option.setAttribute('aria-pressed', String(option.dataset.value === String(value))));
    mark(selected);
    const group = el('div', { className: 'segments' }, buttons);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    return group;
}

function select(options, selected, onSelect, placeholder = NO_CHOICE) {
    const element = el('select', {}, el('option', { value: '', textContent: placeholder }), options.map(({ value, text }) => el('option', { value: String(value), textContent: text })));
    element.value = selected === null ? '' : String(selected);
    element.addEventListener('change', () => onSelect(element.value === '' ? null : element.value));
    return element;
}

const optionsOf = (key) => Object.entries(OPTIONS[key]).map(([value, text]) => ({ value, text }));
const range = (min, max) => Array.from({ length: max - min + 1 }, (_, index) => ({ value: min + index, text: String(min + index) }));

// --- STAN ---

function setValue(key, value) {
    form.record[key] = value;
    form.serverErrors = form.serverErrors.filter((error) => fieldOf(error.field) !== fieldOf(key));
    refresh();
}

const isNew = () => form.id === null;
const snapshot = (record) => JSON.stringify(record);
const hasChanges = () => snapshot(form.record) !== form.original;

const isBadNumber = (value) => !isEmpty(value) && !Number.isInteger(value);

function findBadNumbers(record) {
    return Object.entries(FIELDS)
        .filter(([key, { type }]) => (type === 'integer' && isBadNumber(record[key])) || (type === 'interval' && Object.values(record[key] ?? {}).some(isBadNumber)))
        .map(([field]) => ({ field, message: 'Podaj liczbę całkowitą.' }));
}

function currentErrors() {
    const missing = findMissing(form.record);
    if (form.isProgressionUnknown) missing.push({ field: 'next_progression_id', message: 'Wybierz ćwiczenie z listy.' });
    missing.push(...findBadNumbers(form.record));
    return [...missing, ...form.serverErrors.filter((error) => !missing.some(({ field }) => field === error.field))];
}

function sectionStatus(section, count) {
    if (count > 0) return `⚠ ${count} ${count === 1 ? 'pole' : count < 5 ? 'pola' : 'pól'}`;
    return section === 'media' && MEDIA_FIELDS.every((key) => isEmpty(form.record[key])) ? '–' : '✓';
}

/** Komunikaty, liczniki i pola zależne od innych pól. */
function refresh() {
    const { root, record } = form;
    const errors = currentErrors();
    root.dataset.unsaved = String(hasChanges());

    root.querySelectorAll('[data-field]').forEach((group) => {
        const error = errors.find(({ field }) => fieldOf(field) === group.dataset.field);
        const isShown = Boolean(error) && (form.showMissing || form.serverErrors.includes(error));
        group.classList.toggle('has-error', isShown);
        group.querySelector('.field-error').textContent = isShown ? error.message : '';
    });
    root.querySelectorAll('details[data-section]').forEach((details) => {
        const count = new Set(errors.filter(({ field }) => FIELDS[field]?.section === details.dataset.section).map(({ field }) => fieldOf(field))).size;
        const status = details.querySelector('.section-status');
        status.textContent = sectionStatus(details.dataset.section, count);
        status.classList.toggle('incomplete', count > 0);
    });
    root.querySelector('[data-field="recommended_interval_sec"]').hidden = record.conditioning_style !== 'interval';
    root.querySelector('.editor-todo').textContent = errors.length > 0 ? `Do uzupełnienia lub poprawy: ${errors.length}` : '';
}

// --- KONTROLKI ---

function textControl(key, { isLong = false } = {}) {
    const input = el(isLong ? 'textarea' : 'input', isLong ? { rows: key === 'description' ? 5 : 3 } : { type: 'text' });
    input.value = form.record[key] ?? '';
    input.maxLength = FIELDS[key].max;
    input.addEventListener('input', () => setValue(key, input.value.trim() || null));
    return input;
}

/** Przeglądarka oddaje błędny wpis (np. „9-”) jako pusty tekst; NaN odróżnia go od pola pustego. */
function readNumber(input) {
    if (input.validity.badInput) return NaN;
    return input.value === '' ? null : Number(input.value);
}

function numberControl(value, { min, max }, onChange) {
    const input = el('input', { type: 'number', inputMode: 'numeric', min: String(min), max: String(max), value: value ?? '' });
    input.addEventListener('input', () => onChange(readNumber(input)));
    return input;
}

const integerControl = (key) => numberControl(form.record[key], FIELDS[key], (value) => setValue(key, value));

function choiceControl(key) {
    const options = optionsOf(key);
    return options.length <= MAX_SEGMENTS
        ? segments(FIELDS[key].label, options, form.record[key], (value) => setValue(key, value))
        : select(options, form.record[key], (value) => setValue(key, value));
}

const booleanControl = (key) => segments(FIELDS[key].label, optionsOf(key), form.record[key], (value) => setValue(key, value === 'true'));
const scaleControl = (key) => segments(FIELDS[key].label, range(FIELDS[key].min, FIELDS[key].max), form.record[key], (value) => setValue(key, value));

function chipsControl(key) {
    const chips = optionsOf(key).map(({ value, text }) => {
        const chip = button(text, 'filter-chip editor-chip', () => {
            const isOn = !form.record[key].includes(value);
            setValue(key, isOn ? [...form.record[key], value] : form.record[key].filter((item) => item !== value));
            show(isOn);
        });
        const show = (isOn) => { chip.classList.toggle('active', isOn); chip.setAttribute('aria-pressed', String(isOn)); };
        show(form.record[key].includes(value));
        return chip;
    });
    return el('div', { className: 'editor-chips' }, chips);
}

function equipmentControl() {
    const container = el('div', { className: 'editor-chips' });
    const change = (items) => { setValue('equipment', items); render(); };
    const render = () => {
        const items = form.record.equipment;
        const chips = items.map((item) => {
            const chip = button(`${OPTIONS.equipment[item] || item} ✕`, 'filter-chip editor-chip active', () => change(items.filter((other) => other !== item)));
            chip.setAttribute('aria-label', `Usuń sprzęt: ${OPTIONS.equipment[item] || item}`);
            return chip;
        });
        const available = optionsOf('equipment').filter(({ value }) => !items.includes(value));
        const adder = select(available, null, (value) => value && change([...items, value]), items.length > 0 ? '+ dodaj' : 'Bez sprzętu (dodaj)');
        adder.setAttribute('aria-label', 'Dodaj sprzęt');
        container.replaceChildren(...chips, adder);
    };
    render();
    return container;
}

function doseControl() {
    const { record } = form;
    const KEYS = { reps: 'max_recommended_reps', sec: 'max_recommended_duration' };
    let unit = isEmpty(record[KEYS.sec]) ? 'reps' : 'sec';
    const holder = el('div');
    const renderInput = () => {
        const input = integerControl(KEYS[unit]);
        input.setAttribute('aria-label', FIELDS[KEYS[unit]].label);
        holder.replaceChildren(input);
    };
    renderInput();
    const units = segments('Miara', [{ value: 'reps', text: 'Powtórzenia' }, { value: 'sec', text: 'Sekundy' }], unit, (next) => {
        if (next === unit) return;
        setValue(KEYS[unit], null);
        unit = next;
        renderInput();
    });
    return el('div', {}, units, holder);
}

function intervalControl() {
    const part = (name, text) => el('label', { className: 'interval-part' }, text, numberControl(form.record.recommended_interval_sec?.[name], FIELDS.recommended_interval_sec,
        (value) => setValue('recommended_interval_sec', { rest: null, work: null, ...form.record.recommended_interval_sec, [name]: value })));
    return el('div', { className: 'interval-parts' }, part('work', 'Praca (s)'), part('rest', 'Przerwa (s)'));
}

const exerciseName = (id) => state.exerciseLibrary[id]?.name || id;

function progressionControl() {
    const others = Object.entries(state.exerciseLibrary).filter(([id]) => id !== form.id)
        .map(([id, { name }]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
    const list = el('datalist', { id: 'editor-exercises' }, others.map(({ name }) => el('option', { value: name })));
    const input = el('input', { type: 'text', placeholder: 'Brak. Wpisz nazwę, aby wybrać' });
    input.value = form.record.next_progression_id ? exerciseName(form.record.next_progression_id) : '';
    input.setAttribute('list', list.id);
    input.addEventListener('input', () => {
        const name = input.value.trim().toLowerCase();
        const match = others.find((other) => other.name.toLowerCase() === name);
        form.isProgressionUnknown = name !== '' && !match;
        setValue('next_progression_id', match?.id ?? null);
    });
    return el('div', {}, input, list);
}

const predecessorsOf = (id) => Object.entries(state.exerciseLibrary).filter(([, exercise]) => id && exercise.nextProgressionId === id).map(([, { name }]) => name);

/** Podgląd jako obraz: w ten sposób kod z pliku nie wykona żadnego skryptu. */
function buildPreview(svg) {
    const source = /<svg[^>]*\sxmlns=/i.test(svg) ? svg : svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    return el('img', { className: 'editor-animation', alt: 'Podgląd animacji', src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}` });
}

function animationControl() {
    const container = el('div');
    const change = (svg) => { form.isAnimationChanged = true; setValue('animation_svg', svg?.trim() || null); render(); };
    const file = el('input', { type: 'file', accept: '.svg,image/svg+xml', hidden: true });
    file.addEventListener('change', async () => {
        if (file.files[0]) change(await file.files[0].text());
        file.value = '';
    });
    const code = el('textarea', { rows: 4, hidden: true, placeholder: '<svg …>' });
    code.setAttribute('aria-label', 'Kod SVG');
    code.addEventListener('change', () => change(code.value));
    const render = () => {
        const svg = form.record.animation_svg;
        code.value = svg ?? '';
        container.replaceChildren(
            ...(svg ? [buildPreview(svg)] : []),
            el('div', { className: 'editor-chips' },
                button('Wgraj plik', 'mini-action-btn', () => file.click()),
                button('Wklej kod', 'mini-action-btn', () => { code.hidden = !code.hidden; if (!code.hidden) code.focus(); }),
                svg && button('Usuń animację', 'mini-action-btn', () => change(null))),
            file, code
        );
    };
    render();
    return container;
}

const garminOptions = (names) => Object.entries(names).map(([value, text]) => ({ value, text })).sort((a, b) => a.text.localeCompare(b.text));
const toNumber = (value) => (value === null ? null : Number(value));

function garminControls() {
    const exerciseHolder = el('div');
    const renderExercises = () => {
        const exercises = garminCatalog[form.record.garmin_category]?.exercises || {};
        const list = select(garminOptions(exercises), form.record.garmin_exercise, (value) => setValue('garmin_exercise', toNumber(value)), 'Tylko kategoria');
        list.disabled = Object.keys(exercises).length === 0;
        exerciseHolder.replaceChildren(list);
    };
    const categories = Object.fromEntries(Object.entries(garminCatalog).map(([code, { name }]) => [code, name]));
    const category = select(garminOptions(categories), form.record.garmin_category, (value) => {
        setValue('garmin_exercise', null);
        setValue('garmin_category', toNumber(value));
        renderExercises();
    }, 'Brak odpowiednika');
    renderExercises();
    return [fieldGroup('garmin_category', category), fieldGroup('garmin_exercise', exerciseHolder)];
}

// --- UKŁAD ---

function fieldGroup(key, control, { label = FIELDS[key].label, hint } = {}) {
    const caption = el('label', { className: 'editor-label', textContent: label });
    const input = control.matches('input, select, textarea') ? control : control.querySelector(':scope > input, :scope > select');
    if (input && !input.getAttribute('aria-label')) {
        input.id = `editor-control-${++controlCount}`;
        caption.htmlFor = input.id;
    }
    const group = el('div', { className: 'editor-field' }, caption, hint && el('p', { className: 'editor-hint', textContent: hint }), control, el('p', { className: 'field-error' }));
    group.dataset.field = key;
    return group;
}

const CONTROL_BUILDERS = { text: textControl, integer: integerControl, choice: choiceControl, boolean: booleanControl, list: chipsControl };
const field = (key, options) => fieldGroup(key, CONTROL_BUILDERS[FIELDS[key].type](key), options);

const SECTION_BUILDERS = {
    basic: () => [
        field('name'),
        fieldGroup('description', textControl('description', { isLong: true })),
        field('category_id'),
        fieldGroup('difficulty_level', scaleControl('difficulty_level')),
        fieldGroup('equipment', equipmentControl())
    ],
    dose: () => [
        fieldGroup('max_recommended_reps', doseControl(), { label: 'Maksimum w jednej serii' }),
        field('is_unilateral'),
        fieldGroup('default_tempo', textControl('default_tempo', { isLong: true }), { hint: 'Np. „3-1-3: opis” albo „Izometria: opis”.' }),
        el('details', { className: 'editor-subsection', open: PHASE_TEMPOS.some((key) => !isEmpty(form.record[key])) },
            el('summary', { textContent: 'Tempa dla faz (opcjonalne)' }),
            PHASE_TEMPOS.map((key) => fieldGroup(key, textControl(key, { isLong: true })))),
        field('conditioning_style'),
        fieldGroup('recommended_interval_sec', intervalControl()),
        fieldGroup('metabolic_intensity', scaleControl('metabolic_intensity'))
    ],
    safety: () => [
        el('p', { className: 'editor-hint', textContent: 'Od tych pól zależy, komu aplikacja pokaże ćwiczenie. Nie sprawdzi, czy są poprawne medycznie.' }),
        ...['position', 'primary_plane', 'spine_motion_profile', 'spine_load_level', 'knee_load_level'].map((key) => field(key)),
        field('knee_flexion_max_deg', { hint: 'Puste znaczy „nie wiadomo”; aplikacja traktuje to ostrożnie.' }),
        ...['shoulder_load_level', 'impact_level', 'is_foot_loading', 'overhead_required'].map((key) => field(key)),
        field('tolerance_tags', { label: 'Dobre przy nietolerancji:' })
    ],
    goals: () => [field('goal_tags'), field('pain_relief_zones', { hint: 'Zaznacz tylko strefy, którym ćwiczenie pomaga. Może zostać puste.' })],
    progression: () => {
        const names = predecessorsOf(form.id);
        return [
            fieldGroup('next_progression_id', progressionControl()),
            el('p', { className: 'editor-hint', textContent: `Poprzednie, łatwiejsze: ${names.join(', ') || 'brak'}.` })
        ];
    },
    media: () => [field('youtube_url'), fieldGroup('animation_svg', animationControl()), ...garminControls()]
};

function buildSection([section, title], index) {
    const details = el('details', { className: 'editor-section', open: index === 0 },
        el('summary', {}, el('span', { textContent: title }), el('span', { className: 'section-status' })),
        el('div', { className: 'editor-section-body' }, SECTION_BUILDERS[section]()));
    details.dataset.section = section;
    return details;
}

function renderForm() {
    const title = isNew() ? 'Nowe ćwiczenie' : 'Edycja ćwiczenia';
    const subtitle = isNew() ? 'Identyfikator powstanie z nazwy przy zapisie.' : `${form.savedName} · ${form.id}`;
    form.root.replaceChildren(
        el('div', { className: 'editor-header' },
            button('‹ Atlas', 'nav-btn', close),
            el('div', {}, el('h2', { textContent: title }), el('p', { className: 'editor-hint', textContent: subtitle }))),
        ...Object.entries(SECTIONS).map(buildSection),
        el('div', { className: 'editor-actions' },
            el('p', { className: 'editor-todo', role: 'status' }),
            button('Anuluj', 'nav-btn', close),
            button(isNew() ? 'Dodaj ćwiczenie' : 'Zapisz zmiany', 'action-btn', save)),
        ...(isNew() ? [] : [button('Usuń ćwiczenie', 'nav-btn danger-btn editor-delete', openDeleteDialog)])
    );
    refresh();
}

function showFirstError() {
    form.showMissing = true;
    refresh();
    const groups = [...form.root.querySelectorAll('.has-error')];
    groups.forEach((group) => {
        for (let details = group.closest('details'); details; details = details.parentElement.closest('details')) details.open = true;
    });
    groups[0]?.scrollIntoView({ block: 'center' });
}

// --- DZIAŁANIA ---

function finish(id) {
    const { onClose, root } = form;
    root.dataset.unsaved = 'false';
    root.replaceChildren();
    form = null;
    return onClose(id);
}

function close() {
    if (hasChanges() && !confirm('Masz niezapisane zmiany ćwiczenia. Wyjść bez zapisu?')) return;
    finish(form.id);
}

function describeFailure(error) {
    if (!error.status) return 'Brak połączenia z serwerem. Dane zostają w formularzu. Sprawdź sieć i spróbuj ponownie.';
    return error.status < 500 && error.body?.error ? error.body.error : 'Nie udało się zapisać zmiany. Spróbuj ponownie za chwilę.';
}

async function withLoader(work) {
    showLoader();
    try { return await work(); } finally { hideLoader(); }
}

async function save(event, acceptWarnings = false) {
    if (currentErrors().length > 0) return showFirstError();
    if (!isNew() && !hasChanges()) return close();
    if (form.isBusy) return;
    form.isBusy = true;

    const { animation_svg: animation, ...exercise } = form.record;
    if (form.isAnimationChanged) exercise.animation_svg = animation;
    let response;
    try {
        response = await withLoader(() => dataStore.saveExercise({ id: form.id ?? undefined, version: form.version, exercise, acceptWarnings }));
    } catch (error) {
        form.isBusy = false;
        if (error.body?.errors) {
            form.serverErrors = error.body.errors;
            return showFirstError();
        }
        if (error.body?.warnings) {
            const question = `${error.body.warnings.join('\n')}\n\nAplikacja zaproponuje tę zamianę automatycznie. Zapisać mimo to?`;
            return confirm(question) ? save(event, true) : undefined;
        }
        console.error('Exercise save failed:', error);
        return alert(describeFailure(error));
    }
    if (response.isRemovedFromPlan) alert('Zapisano. Po tej zmianie ćwiczenie nie pasuje do Twoich odpowiedzi, więc zniknęło z ułożonego planu. W jego miejsce wszedł zamiennik, jeżeli był dostępny.');
    return finish(response.id);
}

function openDeleteDialog() {
    const { id, savedName, planDays, sessionCount } = form;
    const predecessors = predecessorsOf(id).length;
    const effects = [
        planDays > 0 ? `Dni planu z tym ćwiczeniem: ${planDays}. Wejdzie zamiennik, a gdy go nie ma, ćwiczenie zniknie.` : 'Nie ma go w ułożonym planie.',
        'Limity, oceny i zamiany znikną u wszystkich użytkowników.',
        ...(predecessors > 0 ? [`Progresje do rozpięcia: ${predecessors}.`] : []),
        `Treningi w Twojej historii: ${sessionCount}. Zostają bez zmian.`
    ];
    const input = el('input', { type: 'text', autocomplete: 'off' });
    input.setAttribute('aria-label', 'Nazwa ćwiczenia');
    const errorBox = el('p', { className: 'form-error', role: 'alert' });
    const confirmButton = button('Usuń trwale', 'nav-btn danger-btn', async () => {
        confirmButton.disabled = true;
        try {
            await withLoader(() => dataStore.deleteExercise(id, savedName));
        } catch (error) {
            console.error('Exercise deletion failed:', error);
            errorBox.textContent = error.status ? describeFailure(error) : 'Brak połączenia. Sprawdź, czy ćwiczenie zniknęło z Atlasu, zanim spróbujesz ponownie.';
            confirmButton.disabled = false;
            return;
        }
        overlay.remove();
        finish(null);
    });
    confirmButton.disabled = true;
    input.addEventListener('input', () => { confirmButton.disabled = input.value.trim() !== savedName.trim(); });

    const dialog = el('div', { className: 'swap-modal editor-delete-dialog', role: 'dialog', ariaModal: 'true' },
        el('h3', { textContent: `Usunąć trwale „${savedName}”?` }),
        el('p', { textContent: 'Tego nie można cofnąć.' }),
        el('ul', {}, effects.map((text) => el('li', { textContent: text }))),
        el('p', { textContent: 'Wpisz nazwę ćwiczenia, aby potwierdzić:' }),
        input, errorBox,
        el('div', { className: 'editor-dialog-buttons' }, button('Anuluj', 'nav-btn', () => overlay.remove()), confirmButton));
    dialog.setAttribute('aria-label', 'Usuwanie ćwiczenia');
    const overlay = el('div', { className: 'modal-overlay' }, dialog);
    document.body.append(overlay);
    input.focus();
}

async function loadGarminCatalog() {
    if (garminCatalog) return;
    const response = await fetch('/shared/garmin-catalog.json');
    if (!response.ok) throw new Error(`Garmin catalog: ${response.status}`);
    garminCatalog = await response.json();
}

function toFormRecord(exercise) {
    const record = Object.fromEntries(Object.entries(FIELDS).map(([key, { type }]) => [key, exercise?.[key] ?? (type === 'list' ? [] : null)]));
    record.equipment = record.equipment.filter((item) => item !== 'none');
    return record;
}

/** id równe null otwiera pusty formularz. onClose(id) dostaje id ćwiczenia albo null, gdy go nie ma. */
export async function openExerciseEditor(id, { onClose }) {
    const [loaded] = await Promise.all([id ? dataStore.fetchExerciseForEdit(id) : null, loadGarminCatalog()]);
    const record = toFormRecord(loaded?.exercise);
    form = {
        id, onClose, record,
        root: screens.exerciseEditor,
        original: snapshot(record),
        version: loaded?.version,
        savedName: loaded?.exercise.name,
        planDays: loaded?.planDays,
        sessionCount: loaded?.sessionCount,
        serverErrors: [],
        showMissing: Boolean(id),
        isAnimationChanged: false,
        isProgressionUnknown: false,
        isBusy: false
    };
    renderForm();
    navigateTo('exerciseEditor');
}

window.addEventListener('beforeunload', (event) => {
    if (form?.root.classList.contains('active') && hasChanges()) event.preventDefault();
});
