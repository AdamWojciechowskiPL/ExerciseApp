// Karta ćwiczenia w podsumowaniu: opis dawki słowami i przyciski oceny.
// Wspólna dla formularza po treningu, ekranu głównego i Historii.
import { parseDose } from '../doseLimits.js';

const MIN_MEASURED_SECONDS = 5; // krótszy pomiar to przypadkowe kliknięcie (jak w shared/dose-limits-core.js)
const SHORT_SET_TOLERANCE = 2;

const DIFFICULTY_CHOICES = [
    { value: 'easy', icon: 'icon-arrow-up', label: 'Za łatwe' },
    { value: 'ok', icon: 'icon-check', label: 'W sam raz' },
    { value: 'hard', icon: 'icon-arrow-down', label: 'Za trudne' }
];

const FREQUENCY_CHOICES = [
    { value: 'like', icon: 'icon-thumb-up', label: 'Częściej' },
    { value: 'dislike', icon: 'icon-thumb-down', label: 'Rzadziej' },
    { value: 'never', icon: 'icon-ban', label: 'Nigdy' }
];

const pluralForm = (count, one, few, many) => {
    if (count === 1) return one;
    const isFew = count % 10 >= 2 && count % 10 <= 4 && !(count % 100 >= 12 && count % 100 <= 14);
    return isFew ? few : many;
};

const sideOf = (set) => String(set.name || '').match(/\((Lewa|Prawa)\)/i)?.[1].toLowerCase() || null;
const formatClock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const formatSeconds = (seconds) => (seconds < 120 ? `${seconds}\u00a0s` : formatClock(seconds));

function describeSetTarget(repsOrTime) {
    const dose = parseDose(repsOrTime);
    if (!dose) return String(repsOrTime ?? '').trim();
    if (dose.unit === 'sec') return dose.inMinutes ? `${dose.value / 60}\u00a0min`.replace('.', ',') : `${dose.value}\u00a0s`;
    return `${dose.value}\u00a0${pluralForm(dose.value, 'powtórzeniu', 'powtórzenia', 'powtórzeń')}`;
}

function describePlan(sets) {
    const isOneSided = sets.some(sideOf);
    const perSide = new Map();
    sets.forEach((set) => perSide.set(sideOf(set), (perSide.get(sideOf(set)) || 0) + 1));
    const count = Math.max(Number(sets[0].totalSets) || 1, ...perSide.values());
    const targets = [...new Set(sets.map((set) => describeSetTarget(set.reps_or_time)).filter(Boolean))];
    const series = `${count} ${pluralForm(count, 'seria', 'serie', 'serii')}`;
    return `${series}${targets.length > 0 ? ` po ${targets.join(' i ')}` : ''}${isOneSided ? ' na stronę' : ''}`;
}

/** { plan, resultLabel, results: [{ text, isShort }] }; results jest puste, gdy czas serii nie był mierzony. */
export function describeSets(sets) {
    const isTimed = parseDose(sets[0].reps_or_time)?.unit === 'sec';
    const isMeasured = sets.some((set) => Number(set.duration) >= MIN_MEASURED_SECONDS);
    const results = !isMeasured ? [] : sets.map((set) => {
        const seconds = Math.round(Number(set.duration) || 0);
        const dose = parseDose(set.reps_or_time);
        const time = seconds > 0 ? (isTimed ? formatSeconds(seconds) : formatClock(seconds)) : 'bez pomiaru';
        return {
            text: [sideOf(set), time].filter(Boolean).join(' '),
            isShort: dose?.unit === 'sec' && seconds >= MIN_MEASURED_SECONDS && seconds < dose.value - SHORT_SET_TOLERANCE
        };
    });
    return { plan: describePlan(sets), resultLabel: isTimed ? 'Wykonane' : 'Czas', results };
}

/** Ocena trudności zapisana w serii; brak oceny znaczy „w sam raz”. */
export function difficultyOf({ difficultyDeviation, rating, rir } = {}) {
    const hasRir = Number.isFinite(rir);
    if (difficultyDeviation === 'easy' || (hasRir && rir >= 4)) return 'easy';
    if (difficultyDeviation === 'hard' || rating === 'hard' || (hasRir && rir <= 0)) return 'hard';
    return 'ok';
}

export const plainExerciseName = (name) => String(name || '').replace(/\s*\((Lewa|Prawa)\)/gi, '').trim();

export function renderDoseHTML(sets) {
    const { plan, resultLabel, results } = describeSets(sets);
    const range = sets[0].romConstraint;
    const rows = [['Plan', plan]];
    if (results.length > 0) {
        rows.push([resultLabel, results.map(({ text, isShort }) => (isShort ? `<span class="is-short">${text}</span>` : text)).join(', ')]);
    }
    if (range) rows.push(['Zakres', range.instruction || `do ${range.limitDegrees}°`]);
    return `<span class="exercise-dose">${rows.map(([label, value]) => `<span class="dose-label">${label}</span><span class="dose-value">${value}</span>`).join('')}</span>`;
}

const renderChoices = (kind, ariaLabel, choices, selected) => `
    <div class="rating-choices" role="group" aria-label="${ariaLabel}">
        ${choices.map(({ value, icon, label }) => `<button type="button" class="rating-choice is-${value}" data-kind="${kind}" data-value="${value}" aria-pressed="${value === selected}"><svg width="16" height="16" aria-hidden="true"><use href="#${icon}"/></svg>${label}</button>`).join('')}
    </div>`;

/** difficulty === undefined: ćwiczenie pominięte, trudności nie ma jak ocenić. */
export function renderRatingHTML({ difficulty, frequency = null, neverMessage }) {
    return `
    <div class="exercise-rating">
        ${difficulty ? renderChoices('difficulty', 'Trudność', DIFFICULTY_CHOICES, difficulty) : ''}
        ${renderChoices('frequency', 'Jak często w planie', FREQUENCY_CHOICES, frequency)}
        <p class="never-message" role="status"${frequency === 'never' ? '' : ' hidden'}>${neverMessage}</p>
    </div>`;
}

const DIFFICULTY_TAGS = { easy: 'Za łatwe', hard: 'Za trudne' };
export const renderDifficultyTag = (difficulty) => `<span class="difficulty-tag is-${difficulty}"${DIFFICULTY_TAGS[difficulty] ? '' : ' hidden'}>${DIFFICULTY_TAGS[difficulty] || ''}</span>`;

export const getChoice = (card, kind) => card.querySelector(`.rating-choice[data-kind="${kind}"][aria-pressed="true"]`)?.dataset.value || null;

export function setChoice(card, kind, value) {
    card.querySelectorAll(`.rating-choice[data-kind="${kind}"]`).forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.value === value));
    });
    if (kind === 'frequency') {
        const message = card.querySelector('.never-message');
        if (message) message.hidden = value !== 'never';
        return;
    }
    const tag = card.querySelector('.difficulty-tag');
    if (tag) tag.outerHTML = renderDifficultyTag(value);
}
