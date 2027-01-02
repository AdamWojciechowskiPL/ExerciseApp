// ExerciseApp/ui/screens/library.js
import { state } from '../../state.js';
import { containers } from '../../dom.js';
import { navigateTo, showLoader, hideLoader } from '../core.js';
import { renderTunerModal, renderPreviewModal } from '../modals.js';
import dataStore from '../../dataStore.js';
import { createAnimationImage } from '../../utils.js';
import { renderExerciseRow } from './libraryCard.js';
import { SCOPES, SORT_OPTIONS, countFilters, emptyFilters, findExercises, getArea, groupExercises, listFilterGroups } from './libraryFilters.js';

const VISIBLE_EQUIPMENT = 6;

// --- STAN ---
const atlas = {
    scope: 'mine',
    search: '',
    filters: emptyFilters(),
    sortBy: 'name',
    openId: null,
    isMenuOpen: false,
    // Grupy przełączone względem stanu domyślnego: osobno dla pełnej listy i dla wyników wyszukiwania.
    toggledGroups: { full: new Set(), narrowed: new Set() }
};

const isNarrowed = () => atlas.search.trim() !== '' || countFilters(atlas.filters) > 0;
const listMode = () => (isNarrowed() ? 'narrowed' : 'full');
const find = (scope = atlas.scope) => findExercises({ ...atlas, scope });

/** Domyślnie otwarta jest pierwsza partia ciała, a przy wyszukiwaniu wszystkie. */
function isGroupOpen(groupId, index) {
    const isOpenByDefault = isNarrowed() || index === 0;
    return isOpenByDefault !== atlas.toggledGroups[listMode()].has(groupId);
}

function toggleGroup(groupId) {
    const toggled = atlas.toggledGroups[listMode()];
    if (!toggled.delete(groupId)) toggled.add(groupId);
}

function clearFilters() {
    atlas.search = '';
    atlas.filters = emptyFilters();
}

// --- EKRAN ---

export const renderLibraryScreen = async () => {
    navigateTo('library');
    const container = containers.exerciseLibrary;
    if (!container) return;
    await refreshPreferences();

    container.innerHTML = `
        <div class="atlas-toolbar">
            <div class="atlas-search">
                <input type="search" id="atlas-search" placeholder="Szukaj ćwiczenia" aria-label="Szukaj ćwiczenia" autocomplete="off">
            </div>
            <button type="button" id="atlas-filters-btn" class="nav-btn"></button>
            ${state.isOwner ? '<button type="button" id="add-exercise-btn" class="nav-btn" aria-label="Dodaj ćwiczenie">＋</button>' : ''}
        </div>
        <div id="atlas-scopes" class="atlas-scopes" role="group" aria-label="Zakres ćwiczeń"></div>
        <div id="atlas-list"></div>
    `;
    attachEvents(container);
    renderAtlas();
};

/** Oceny, limity i zamiany mogły się zmienić od ostatniego razu. */
async function refreshPreferences() {
    try {
        await dataStore.fetchUserPreferences();
    } catch (error) {
        console.warn('Błąd odświeżania preferencji w Atlasie:', error);
    }
}

async function refreshAtlas() {
    await refreshPreferences();
    renderAtlas();
}

function renderAtlas() {
    const search = document.getElementById('atlas-search');
    const list = document.getElementById('atlas-list');
    if (!search || !list) return;
    if (search.value !== atlas.search) search.value = atlas.search;
    if (!isNarrowed()) atlas.toggledGroups.narrowed.clear();

    const filterCount = countFilters(atlas.filters);
    document.getElementById('atlas-filters-btn').innerHTML = `Filtry${filterCount > 0 ? ` <span class="atlas-filter-count">${filterCount}</span>` : ''}`;
    document.getElementById('atlas-scopes').innerHTML = SCOPES.map(({ id, label }) => `
        <button type="button" data-scope="${id}" aria-pressed="${id === atlas.scope}">${label} <small>${findExercises({ scope: id, search: '', filters: {} }).length}</small></button>`).join('');

    const groups = groupExercises(find(), atlas.sortBy);
    list.innerHTML = (groups.map(renderGroup).join('') || '<p class="atlas-empty">Brak ćwiczeń.</p>') + renderListFooter();
    showAnimation(list);
}

function renderGroup({ id, label, exercises }, index) {
    const isOpen = isGroupOpen(id, index);
    const rows = isOpen ? exercises.map((ex) => renderExerciseRow(ex, { isOpen: ex.id === atlas.openId, isMenuOpen: atlas.isMenuOpen })).join('') : '';
    return `
        <button type="button" class="atlas-group" data-group="${id}" aria-expanded="${isOpen}">${label} <small>${exercises.length}</small></button>
        ${rows}`;
}

/** Przy wyszukiwaniu mówi, ile ćwiczeń pasuje poza bieżącą zakładką, żeby wykluczone nie wyglądały na brakujące. */
function renderListFooter() {
    if (!isNarrowed()) return '';
    const elsewhere = find('all').length - find().length;
    return `<div class="atlas-footer">
        ${elsewhere > 0 ? `<button type="button" class="nav-btn" data-list="show-all">Poza tą zakładką pasuje: ${elsewhere}. Pokaż</button>` : ''}
        <button type="button" class="nav-btn" data-list="clear">Wyczyść wyszukiwanie i filtry</button>
    </div>`;
}

async function showAnimation(list) {
    const frame = list.querySelector('.atlas-animation');
    if (!frame) return;
    const svg = await dataStore.fetchExerciseAnimation(atlas.openId);
    // W czasie pobierania lista mogła zostać narysowana od nowa; wtedy ramka jest już poza stroną.
    if (!frame.isConnected) return;
    if (svg) frame.replaceChildren(createAnimationImage(svg));
    else {
        frame.textContent = 'Nie udało się wczytać animacji.';
        frame.disabled = true;
    }
}

/** Zamknięcie poprzedniej karty skraca listę, więc dotknięty element musi zostać w tym samym miejscu ekranu. */
function renderInPlace(selector) {
    const top = () => document.querySelector(selector)?.getBoundingClientRect().top;
    const before = top();
    renderAtlas();
    const after = top();
    if (before !== undefined && after !== undefined) window.scrollBy({ top: after - before, behavior: 'instant' });
}

// --- PANEL FILTRÓW ---

function openFilterPanel() {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay atlas-filter-overlay';
    let isEquipmentExpanded = false;

    const chip = (group, { id, label }, isOn) => `<button type="button" class="filter-chip ${isOn ? 'active' : ''}" data-group="${group}" data-option="${id}" aria-pressed="${isOn}">${label}</button>`;
    const renderOptions = ({ id, options }) => {
        const chosen = atlas.filters[id];
        const isShortened = id === 'equipment' && !isEquipmentExpanded && options.length > VISIBLE_EQUIPMENT;
        const visible = isShortened ? options.filter((option, index) => index < VISIBLE_EQUIPMENT || chosen.includes(option.id)) : options;
        return visible.map((option) => chip(id, option, chosen.includes(option.id))).join('')
            + (isShortened ? '<button type="button" class="filter-chip" data-more>Więcej…</button>' : '');
    };
    const render = () => {
        overlay.innerHTML = `
            <div class="atlas-filter-panel" role="dialog" aria-modal="true" aria-label="Filtry">
                <div class="atlas-filter-header"><h3>Filtry</h3><button type="button" class="nav-btn" data-clear>Wyczyść</button></div>
                <div class="atlas-filter-body">
                    ${listFilterGroups().map((group) => `<h4>${group.label}</h4><div class="atlas-chips">${renderOptions(group)}</div>`).join('')}
                    <h4>Kolejność w grupie</h4>
                    <div class="atlas-chips">${SORT_OPTIONS.map((option) => chip('sort', option, option.id === atlas.sortBy)).join('')}</div>
                </div>
                <button type="button" class="action-btn" data-close>Pokaż ćwiczenia (${find().length})</button>
            </div>`;
    };
    const rerender = () => {
        const scroll = overlay.querySelector('.atlas-filter-body').scrollTop;
        render();
        overlay.querySelector('.atlas-filter-body').scrollTop = scroll;
        renderAtlas();
    };

    overlay.addEventListener('click', ({ target }) => {
        if (target === overlay || target.closest('[data-close]')) return overlay.remove();
        const option = target.closest('[data-option]');
        if (target.closest('[data-more]')) isEquipmentExpanded = true;
        else if (target.closest('[data-clear]')) atlas.filters = emptyFilters();
        else if (option?.dataset.group === 'sort') atlas.sortBy = option.dataset.option;
        else if (option) {
            const { group, option: id } = option.dataset;
            const chosen = atlas.filters[group];
            atlas.filters[group] = chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id];
        } else return undefined;
        return rerender();
    });
    render();
    document.body.append(overlay);
}

// --- DZIAŁANIA NA ĆWICZENIU ---

const ROW_CHANGES = {
    restore: { save: (id) => dataStore.removeFromBlacklist(id) },
    hide: {
        question: 'Usunąć to ćwiczenie z obecnego i kolejnych planów? Cofniesz to w zakładce „Ukryte”.',
        save: (id) => dataStore.addToBlacklist(id)
    },
    'undo-variant': {
        question: 'Cofnąć zamianę? Pierwotne ćwiczenie może wrócić od następnego wygenerowanego planu.',
        save: (id) => dataStore.restoreVariant(id)
    }
};

async function changeRow(button, id, { question, save }) {
    if (question && !confirm(question)) return;
    button.disabled = true;
    showLoader();
    try {
        await save(id);
        await refreshAtlas();
    } catch (error) {
        console.error('Exercise change failed:', error);
        button.disabled = false;
        alert('Nie udało się zapisać zmiany. Sprawdź połączenie i spróbuj ponownie.');
    } finally {
        hideLoader();
    }
}

/** Formularz ładuje się dopiero na żądanie, bo używa go tylko właściciel. */
async function openEditor(id = null) {
    showLoader();
    try {
        const { openExerciseEditor } = await import('./exerciseEditor.js');
        await openExerciseEditor(id, { onClose: showAfterEditing });
    } catch (error) {
        console.error('Exercise editor failed to open:', error);
        alert('Nie udało się wczytać ćwiczenia. Sprawdź połączenie i spróbuj ponownie.');
    } finally {
        hideLoader();
    }
}

async function showAfterEditing(id) {
    const exercise = state.exerciseLibrary[id];
    if (exercise) revealExercise({ id, ...exercise });
    await renderLibraryScreen();
    if (exercise) document.querySelector(`.atlas-row[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' });
}

/** Nowe albo zmienione ćwiczenie może nie pasować do poprzedniej zakładki, filtrów ani otwartych grup. */
function revealExercise(exercise) {
    atlas.openId = exercise.id;
    atlas.isMenuOpen = false;
    const isListed = () => find().some(({ id }) => id === exercise.id);
    if (!isListed()) clearFilters();
    if (!isListed()) atlas.scope = 'all';
    const groupId = getArea(exercise).id;
    const index = groupExercises(find(), atlas.sortBy).findIndex(({ id }) => id === groupId);
    if (!isGroupOpen(groupId, index)) toggleGroup(groupId);
}

const ROW_ACTIONS = {
    menu: () => { atlas.isMenuOpen = !atlas.isMenuOpen; renderInPlace('.atlas-row.open'); },
    edit: (id) => openEditor(id),
    tune: (id) => renderTunerModal(id, refreshAtlas),
    video: (id, button) => window.open(button.dataset.url, '_blank'),
    preview: async (id) => {
        const svg = await dataStore.fetchExerciseAnimation(id);
        if (svg) renderPreviewModal(svg, state.exerciseLibrary[id].name);
    }
};

function handleListClick({ target }) {
    const button = target.closest('button');
    if (!button) return undefined;
    const { group, list, action } = button.dataset;
    if (group) {
        toggleGroup(group);
        return renderInPlace(`.atlas-group[data-group="${group}"]`);
    }
    if (list) {
        if (list === 'show-all') atlas.scope = 'all';
        else clearFilters();
        return renderAtlas();
    }

    const { id } = button.closest('.atlas-row').dataset;
    if (button.classList.contains('atlas-row-header')) {
        atlas.openId = atlas.openId === id ? null : id;
        atlas.isMenuOpen = false;
        return renderInPlace(`.atlas-row[data-id="${CSS.escape(id)}"]`);
    }
    return ROW_CHANGES[action] ? changeRow(button, id, ROW_CHANGES[action]) : ROW_ACTIONS[action]?.(id, button);
}

function attachEvents(container) {
    container.querySelector('#atlas-search').addEventListener('input', ({ target }) => {
        atlas.search = target.value;
        renderAtlas();
    });
    container.querySelector('#atlas-filters-btn').addEventListener('click', openFilterPanel);
    container.querySelector('#add-exercise-btn')?.addEventListener('click', () => openEditor());
    container.querySelector('#atlas-scopes').addEventListener('click', ({ target }) => {
        const button = target.closest('button');
        if (!button) return;
        atlas.scope = button.dataset.scope;
        renderAtlas();
    });
    container.querySelector('#atlas-list').addEventListener('click', handleListClick);
}
