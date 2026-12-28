// ExerciseApp/ui/painCheck.js
// Pytanie o ból po treningu i przeliczenie planu.
import { state } from '../state.js';
import dataStore from '../dataStore.js';
import { redirectIfBlocked } from '../safetyGate.js';
import { PENDING_PLAN_REFRESH_KEY } from '../clinicalContext.js';
import { showLoader, hideLoader } from './core.js';

const PAIN_VALUES = Array.from({ length: 11 }, (_, value) => value);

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

export function buildPainFeedback(maxPain) {
    return {
        type: 'pain_monitoring',
        schema_version: 1,
        during: { max_nprs: maxPain }
    };
}
