// ExerciseApp/ui/painCheck.js
// Pytania o ból: po treningu i następnego dnia.
import { state } from '../state.js';
import dataStore from '../dataStore.js';
import { getISODate } from '../utils.js';
import { applyServerSafetyBlock, raiseSafetyBlock, redirectIfBlocked } from '../safetyGate.js';
import { PENDING_PLAN_REFRESH_KEY, shouldRefreshPlanForPain } from '../clinicalContext.js';
import { showLoader, hideLoader } from './core.js';

const NEXT_DAY_WINDOW_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

const PAIN_VALUES = Array.from({ length: 11 }, (_, value) => value);
const NEXT_DAY_OPTIONS = [
    { value: 'better', label: 'Lepiej' },
    { value: 'same', label: 'Tak samo' },
    { value: 'worse', label: 'Gorzej' }
];
const NEXT_DAY_SYMPTOMS = [
    { field: 'neuro_red_flags', label: 'Nowe drętwienie, mrowienie lub osłabienie nogi albo ręki' },
    { field: 'stiffness_increased', label: 'Większa sztywność niż przed treningiem' },
    { field: 'swelling', label: 'Obrzęk' },
    { field: 'night_pain', label: 'Ból obudził mnie w nocy' }
];

export function generatePainScaleHTML(name, question, selected = null) {
    const buttons = PAIN_VALUES.map((value) => `
        <label class="pain-scale-option">
            <input type="radio" name="${name}" value="${value}" ${selected === value ? 'checked' : ''}>
            <span>${value}</span>
        </label>`).join('');
    return `
        <fieldset class="pain-scale">
            <legend>${question}</legend>
            <div class="pain-scale-options">${buttons}</div>
            <div class="pain-scale-ends"><span>0 = brak bólu</span><span>10 = najgorszy możliwy</span></div>
        </fieldset>`;
}

export function readPainScale(root, name) {
    const checked = root.querySelector(`input[name="${name}"]:checked`);
    return checked ? parseInt(checked.value, 10) : null;
}

// Trening nie rusza przy blokadzie ani wtedy, gdy plan nie uwzględnia jeszcze zgłoszonego bólu.
export async function redirectIfTrainingOnHold() {
    if (await redirectIfBlocked()) return true;
    if (!localStorage.getItem(PENDING_PLAN_REFRESH_KEY)) return false;
    await refreshPlan();
    await showMainScreen();
    return true;
}

async function showMainScreen() {
    const { renderMainScreen } = await import('./screens/dashboard.js');
    await renderMainScreen(false);
}

// Znacznik stawiamy przed próbą: przerwane połączenie też ma wstrzymać dotychczasowy plan. Usuwa go udane generowanie.
export async function refreshPlan() {
    showLoader();
    localStorage.setItem(PENDING_PLAN_REFRESH_KEY, '1');
    try {
        await dataStore.generateDynamicPlan(state.settings.wizardData);
        const { clearPlanFromStorage } = await import('./screens/dashboard.js');
        clearPlanFromStorage();
    } catch (error) {
        console.error('[PainCheck] Plan nie został odświeżony:', error);
        if (!error.body?.safety_block) alert(error.body?.message || 'Nie udało się zmienić planu po zgłoszonym bólu, dlatego treningi są na razie wstrzymane. Sprawdź połączenie i spróbuj ponownie.');
    } finally {
        hideLoader();
    }
}

// Pytamy o ostatnią sesję, najwcześniej następnego dnia i nie później niż po trzech dniach.
export function getSessionAwaitingNextDayAnswer(now = new Date()) {
    const sessions = Object.values(state.userProgress).flat()
        .filter((session) => session.completedAt)
        .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
    const last = sessions[0];
    if (!last || last.feedback?.type !== 'pain_monitoring' || last.feedback.after24h) return null;
    const completedAt = new Date(last.completedAt);
    const isToday = getISODate(completedAt) === getISODate(now);
    return !isToday && now - completedAt <= NEXT_DAY_WINDOW_DAYS * DAY_MS ? last : null;
}

export function createNextDayCard(session, onAnswered) {
    const card = document.createElement('section');
    card.className = 'next-day-card';
    const date = new Date(session.completedAt).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
    card.innerHTML = `
        <h3>Jak było rano po treningu?</h3>
        <p>Trening: ${date}. Porównaj ból z tym z dnia treningu.</p>
        <form class="next-day-details">
            <div class="next-day-options">${NEXT_DAY_OPTIONS.map(({ value, label }) => `<label class="check-row"><input type="radio" name="response" value="${value}"><span>${label}</span></label>`).join('')}</div>
            <div class="next-day-scale hidden">${generatePainScaleHTML('next-day-pain', 'Najsilniejszy ból od tamtego treningu')}</div>
            <p><strong>Czy od treningu pojawiło się coś z tej listy?</strong> Zaznacz także wtedy, gdy ból jest mniejszy.</p>
            <div>${NEXT_DAY_SYMPTOMS.map(({ field, label }) => `<label class="check-row"><input type="checkbox" name="${field}"><span>${label}</span></label>`).join('')}</div>
            <button type="submit" class="action-btn">Zapisz odpowiedź</button>
        </form>
        <p class="form-error" role="alert"></p>`;

    const error = card.querySelector('.form-error');
    const details = card.querySelector('.next-day-details');

    const save = async (answer) => {
        showLoader();
        error.textContent = '';
        try {
            const { painStatus, safety_block } = await dataStore.saveNextDayFeedback(session, answer);
            if (safety_block) applyServerSafetyBlock(safety_block);
            else if (shouldRefreshPlanForPain(painStatus)) await refreshPlan();
            await onAnswered();
        } catch (saveError) {
            console.error('[PainCheck] Odpowiedź nie została zapisana:', saveError);
            if (answer.neuro_red_flags) {
                raiseSafetyBlock(['progressive_neuro_deficit']);
                await onAnswered();
                return;
            }
            error.textContent = 'Odpowiedź nie została zapisana. Sprawdź połączenie i spróbuj ponownie.';
        } finally {
            hideLoader();
        }
    };

    details.addEventListener('change', () => {
        error.textContent = '';
        card.querySelector('.next-day-scale').classList.toggle('hidden', details.elements.response.value !== 'worse');
    });
    details.addEventListener('submit', (event) => {
        event.preventDefault();
        const response = details.elements.response.value;
        if (!response) { error.textContent = 'Zaznacz: lepiej, tak samo albo gorzej.'; return; }
        const symptoms = Object.fromEntries(NEXT_DAY_SYMPTOMS.map(({ field }) => [field, details.elements[field].checked]));
        if (response !== 'worse') { save({ response, ...symptoms }); return; }
        const maxPain = readPainScale(details, 'next-day-pain');
        if (maxPain === null) { error.textContent = 'Zaznacz ból od 0 do 10.'; return; }
        save({ response, max_nprs: maxPain, ...symptoms });
    });
    return card;
}

export function buildPainFeedback(maxPain) {
    return {
        type: 'pain_monitoring',
        schema_version: 1,
        during: { max_nprs: maxPain }
    };
}
