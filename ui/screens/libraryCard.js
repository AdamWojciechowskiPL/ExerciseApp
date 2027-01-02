// ExerciseApp/ui/screens/libraryCard.js
// Atlas: wiersz ćwiczenia i jego rozwinięta karta.
import { state } from '../../state.js';
import { extractYoutubeId } from '../../utils.js';
import { describeDose, listDoseLimits } from '../../doseLimits.js';
import '../../shared/exercise-dictionary.js';
import { formatEquipmentList } from '../equipmentLabels.js';
import { PHASE_LABELS } from '../modals.js';
import { findVariantSwap, getCategoryLabel, isFavorite, isHidden } from './libraryFilters.js';

const { position: POSITION_LABELS, spine_load_level: LOAD_LABELS } = globalThis.__ExerciseDictionary.OPTIONS;
const LOAD_STEPS = ['low', 'medium', 'high'];
const MAX_LEVEL = 5;
const UNIT_LABELS = { sec: 's', reps: 'powt.' };
const LIMIT_LABELS = { ceiling: 'Najwyżej', floor: 'Co najmniej' };

const REJECTIONS = {
    missing_equipment: 'Brak sprzętu',
    physical_restriction: 'Przeciwwskazanie',
    biomechanics_mismatch: 'Niewskazane przy zgłoszonym bólu',
    severity_filter: 'Za intensywne przy obecnym bólu',
    diagnosis_contraindication: 'Niewskazane przy rozpoznaniu',
    medical_precaution: 'Niewskazane przy stanie zdrowia',
    too_hard_calculated: 'Za trudne na Twój poziom'
};

const note = (text, kind = '') => `<span class="atlas-note ${kind}">${text}</span>`;

/** Dlaczego ćwiczenia nie ma w „Dla mnie” albo null. */
function describeExclusion(ex) {
    if (isHidden(ex.id)) return 'Ukryte przez Ciebie';
    return ex.isAllowed === false ? REJECTIONS[ex.rejectionReason] || REJECTIONS.physical_restriction : null;
}

function describeSwap(ex) {
    const swap = findVariantSwap(ex.id);
    const other = swap && state.exerciseLibrary[swap.otherId];
    if (!other) return null;
    if (swap.role === 'replaced') return `Zastąpione przez: ${other.name}`;
    const isHarder = (ex.difficultyLevel || 1) > (other.difficultyLevel || 1);
    return `${isHarder ? 'Trudniejsza' : 'Łatwiejsza'} wersja zamiast: ${other.name}`;
}

function renderLevel(level) {
    const dots = Array.from({ length: MAX_LEVEL }, (_, index) => `<i class="${index < level ? 'on' : ''}"></i>`).join('');
    return `<span class="atlas-level" role="img" aria-label="Trudność ${level} z ${MAX_LEVEL}">${dots}</span>`;
}

// --- CZĘŚCI KARTY ---

const section = (title, body, className = '') => `<section class="atlas-section ${className}"><h4>${title}</h4>${body}</section>`;
const fact = (label, value) => `<div class="atlas-fact"><span>${label}</span><b>${value}</b></div>`;

function describeMaximum(ex) {
    if (Number(ex.maxDuration) > 0) return `${ex.maxDuration}\u00a0s`;
    return Number(ex.maxReps) > 0 ? `${ex.maxReps}\u00a0powt.` : null;
}

function renderDose(ex) {
    const maximum = describeMaximum(ex);
    const limits = listDoseLimits(ex.id);
    if (limits.length === 0) return maximum ? section('Dawka', fact('Maksimum w serii', `${maximum}${ex.isUnilateral ? ' na stronę' : ''}`)) : '';

    const rows = limits.map(({ kind, unit, set, total, phase }) => `
        <tr><th scope="row">${LIMIT_LABELS[kind]}${phase ? `<small>faza: ${PHASE_LABELS[phase] || phase}</small>` : ''}</th>
            <td>${set}\u00a0${UNIT_LABELS[unit]}</td><td>${total}\u00a0${UNIT_LABELS[unit]}</td></tr>`).join('');
    const footnote = [ex.isUnilateral && 'Liczone na jedną stronę.', maximum && `Maksimum z bazy: ${maximum} w serii.`].filter(Boolean).join(' ');
    return section('Twoje limity', `
        <table><thead><tr><td></td><th scope="col">Jedna seria</th><th scope="col">Razem</th></tr></thead><tbody>${rows}</tbody></table>
        ${footnote ? `<p>${footnote}</p>` : ''}`, 'atlas-limits');
}

function renderTempo(tempo) {
    if (!tempo) return '';
    const [, head, description] = tempo.match(/^([^:]+):\s*([\s\S]*)$/) || [null, tempo, ''];
    return `<div class="atlas-tempo"><b>${/^\d/.test(head) ? `Tempo ${head}` : head}</b>${description}</div>`;
}

function renderLoad(label, level) {
    const key = { moderate: 'medium', none: 'low' }[level] || level;
    const steps = LOAD_STEPS.indexOf(key) + 1;
    const bar = LOAD_STEPS.map((_, index) => `<i class="${index < steps ? 'on' : ''}"></i>`).join('');
    return `<div class="atlas-load ${steps > 0 ? key : 'unknown'}"><span>${label}</span><span class="atlas-load-bar" aria-hidden="true">${bar}</span><b>${steps > 0 ? LOAD_LABELS[key].toLowerCase() : 'brak danych'}</b></div>`;
}

function renderActions(ex, isMenuOpen) {
    const action = (name, label, extra = '') => `<button type="button" class="nav-btn" data-action="${name}" ${extra}>${label}</button>`;
    const videoId = extractYoutubeId(ex.youtube_url);
    const isHiddenByUser = isHidden(ex.id);
    const menu = [
        !isHiddenByUser && action('hide', 'Ukryj u mnie'),
        state.overrides?.[ex.id] && action('undo-variant', 'Cofnij zamianę'),
        state.isOwner && action('edit', 'Edytuj')
    ].filter(Boolean).join('');
    return `
        <div class="atlas-actions">
            ${isHiddenByUser ? action('restore', 'Przywróć') : ''}
            ${videoId ? action('video', 'Wideo', `data-url="https://youtu.be/${videoId}"`) : ''}
            ${action('tune', 'Limity i ocena')}
            ${menu ? action('menu', '⋯', `aria-label="Więcej działań" aria-expanded="${isMenuOpen}"`) : ''}
        </div>
        ${menu && isMenuOpen ? `<div class="atlas-actions atlas-menu">${menu}</div>` : ''}`;
}

function renderDetails(ex, isMenuOpen) {
    return `
        <div class="atlas-card">
            ${ex.hasAnimation ? '<button type="button" class="atlas-animation" data-action="preview" aria-label="Powiększ animację">Wczytuję animację…</button>' : ''}
            ${renderDose(ex)}
            ${section('Jak wykonać', `<p>${ex.description || 'Brak opisu.'}</p>${renderTempo(ex.defaultTempo)}`)}
            ${section('Obciążenie', renderLoad('Kręgosłup', ex.spineLoadLevel) + renderLoad('Kolana', ex.kneeLoadLevel) + renderLoad('Barki', ex.shoulderLoadLevel) + renderLoad('Wstrząsy', ex.impactLevel))}
            ${section('Informacje', fact('Pozycja', POSITION_LABELS[ex.position] || 'brak danych') + fact('Kategoria', getCategoryLabel(ex.categoryId)))}
            ${renderActions(ex, isMenuOpen)}
        </div>`;
}

export function renderExerciseRow(ex, { isOpen, isMenuOpen }) {
    const exclusion = describeExclusion(ex);
    const swap = describeSwap(ex);
    // W otwartej karcie limity są w osobnej ramce.
    const limits = isOpen ? [] : listDoseLimits(ex.id).map((limit) => note(`${LIMIT_LABELS[limit.kind]}: ${describeDose(limit, limit.unit)}`));
    const icon = `icon-pos-${(ex.position || 'standing').replace('_', '-')}`;

    return `
    <div class="atlas-row ${isOpen ? 'open' : ''} ${exclusion ? 'excluded' : ''}" data-id="${ex.id}">
        <button type="button" class="atlas-row-header" aria-expanded="${isOpen}">
            <svg width="28" height="28" aria-hidden="true"><use href="#${icon}"/></svg>
            <span class="atlas-row-main">
                <span class="atlas-name">${ex.name}${isFavorite(ex.id) ? ' <span class="atlas-favorite" role="img" aria-label="Ulubione">★</span>' : ''}</span>
                <span class="atlas-equipment">${formatEquipmentList([ex])}</span>
                ${exclusion ? note(exclusion, 'danger') : ''}${swap ? note(swap) : ''}${limits.join('')}
            </span>
            ${renderLevel(ex.difficultyLevel || 1)}
            <span class="atlas-arrow" aria-hidden="true"></span>
        </button>
        ${isOpen ? renderDetails(ex, isMenuOpen) : ''}
    </div>`;
}
