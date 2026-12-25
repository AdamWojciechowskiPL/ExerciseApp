// ExerciseApp/ui/wizard.js
import { state } from '../state.js';
import dataStore from '../dataStore.js';
import { navigateTo, showLoader, hideLoader } from './core.js';
import { renderMainScreen } from './screens/dashboard.js';
import { APPROVED_DIAGNOSES, HOBBY_OPTIONS, MEDICAL_DIAGNOSIS_OPTIONS, RESTRICTION_OPTIONS } from './wizardCanonical.js';
import { formatEquipmentList, getEquipmentLabel, getUniqueEquipment, normalizeEquipment } from './equipmentLabels.js';
import '../shared/clinical-core/triage.js';
import { getActiveSafetyBlock, raiseSafetyBlock } from '../safetyGate.js';

const { CODES, collectBlockingCodes, getRedFlagsForLocations } = globalThis.__ClinicalTriage;

const SCREENING_VERSION = 2;
const HEALTH_CONSENT_VERSION = 1;

let currentStep = 0;
let wizardAnswers = {};

const STEPS = [
    { id: 'start', title: 'Witaj', render: renderIntro },
    { id: 'consent', title: 'Dane o zdrowiu', render: renderConsent },
    { id: 'about', title: 'O Tobie', render: renderAbout },
    { id: 'p1', title: 'Mapa Ciała', render: renderP1 },
    { id: 'p2', title: 'Nasilenie', render: renderP2 },
    { id: 'p3', title: 'Charakter', render: renderP3 },
    { id: 'p4', title: 'Rozpoznanie', render: renderP4 },
    { id: 'p4b', title: 'Objawy alarmowe', render: renderP4b },
    { id: 'p4c', title: 'Przebieg objawów', render: renderP4c },
    { id: 'p16b', title: 'Aktualna aktywność', render: renderP16b },
    { id: 'p4d', title: 'Serce i krążenie', render: renderP4d },
    { id: 'clearance', title: 'Zgoda lekarza', render: renderClearance },
    { id: 'p5', title: 'Co nasila?', render: renderP5 },
    { id: 'p6', title: 'Co pomaga?', render: renderP6 },
    { id: 'p7', title: 'Wpływ na życie', render: renderP7 },
    { id: 'p8', title: 'Tryb dnia', render: renderP8 },
    { id: 'p9', title: 'Aktywność', render: renderP9 },
    { id: 'p10', title: 'Sprzęt', render: renderP10 },
    { id: 'p11', title: 'Doświadczenie', render: renderP11 },
    { id: 'p12', title: 'Twój Kalendarz', render: renderP12 },
    { id: 'p13', title: 'Priorytety', render: renderP13 },
    { id: 'p14', title: 'Główny Cel', render: renderP14 },
    { id: 'p15', title: 'Cele Extra', render: renderP15 },
    { id: 'p16', title: 'Ograniczenia', render: renderP16 },
    { id: 'summary', title: 'Gotowe', render: renderSummary },
    { id: 'generating', title: 'Przetwarzanie', render: renderProcessing }
];

// Etykiety: shared/clinical-core/triage.js. Pytamy tylko o objawy pasujące do miejsca bólu.
const RED_FLAG_OPTIONS = [
    { val: 'trauma_major_recent', label: CODES.trauma_major_recent.label },
    { val: 'minor_trauma_high_fragility', label: CODES.minor_trauma_high_fragility.label },
    { val: 'cauda_equina_symptoms', label: CODES.cauda_equina_symptoms.label },
    { val: 'progressive_neuro_deficit', label: CODES.progressive_neuro_deficit.label },
    { val: 'oncologic_history_or_cancer_suspicion', label: CODES.oncologic_history_or_cancer_suspicion.label },
    { val: 'infection_risk_significant', label: CODES.infection_risk_significant.label },
    { val: 'fracture_risk_osteoporosis_steroids', label: CODES.fracture_risk_osteoporosis_steroids.label },
    { val: 'night_rest_pain_unrelenting', label: CODES.night_rest_pain_unrelenting.label },
    { val: 'neck_vascular_symptoms', label: CODES.neck_vascular_symptoms.label },
    { val: 'calf_dvt_suspected', label: CODES.calf_dvt_suspected.label },
    { val: 'new_pain_after_cancer', label: CODES.new_pain_after_cancer.label },
    { val: 'hot_swollen_joint', label: CODES.hot_swollen_joint.label },
    { val: 'knee_unable_to_bear_weight', label: CODES.knee_unable_to_bear_weight.label },
    { val: 'myelopathy_symptoms', label: CODES.myelopathy_symptoms.label },
    { val: 'unexplained_weight_loss', label: CODES.unexplained_weight_loss.label },
    { val: 'knee_locking_giving_way', label: CODES.knee_locking_giving_way.label },
    { val: 'none', label: '✅ Żadna z powyższych' }
];

const AGE_OPTIONS = [
    { val: 'under_18', label: 'Mniej niż 18 lat' },
    { val: 'age_18_39', label: '18–39 lat' },
    { val: 'age_40_64', label: '40–64 lata' },
    { val: 'age_65_plus', label: '65 lat i więcej' }
];

const HEALTH_CONDITION_OPTIONS = [
    { val: 'pregnancy_postpartum', label: 'Ciąża lub pierwsze 12 tygodni po porodzie' },
    { val: 'recent_surgery_12w', label: 'Operacja w ostatnich 12 tygodniach' },
    { val: 'osteoporosis', label: 'Osteoporoza' },
    { val: 'anticoagulants', label: 'Leki przeciwkrzepliwe („na rozrzedzenie krwi”)' },
    { val: 'steroids_longterm', label: 'Steroidy przyjmowane przewlekle' },
    { val: 'cancer_history', label: 'Choroba nowotworowa, obecnie lub w przeszłości' },
    { val: 'none', label: '✅ Żadna z powyższych' }
];

const RED_FLAG_VALUES = new Set(RED_FLAG_OPTIONS.map((opt) => opt.val));

const MEDICAL_SCREENING_OPTIONS = [
    { val: 'cvd', label: 'Zdiagnozowana choroba sercowo-naczyniowa' },
    { val: 'metabolic', label: 'Zdiagnozowana choroba metaboliczna (np. cukrzyca)' },
    { val: 'renal', label: 'Zdiagnozowana choroba nerek' },
    { val: 'chest_pain_exertional', label: 'Ból w klatce piersiowej podczas wysiłku' },
    { val: 'syncope_exertional', label: 'Omdlenia / zasłabnięcia podczas wysiłku' },
    { val: 'dyspnea_disproportionate', label: 'Duszność nieproporcjonalna do wysiłku lub w spoczynku' },
    { val: 'recent_cardiac_event', label: 'Niedawny incydent sercowy lub brak zgody lekarza na wysiłek' },
    { val: 'uncontrolled_hypertension', label: 'Niekontrolowane nadciśnienie' },
    { val: 'none', label: '✅ Żadna z powyższych' }
];

const PAIN_ONLY_ZONES = new Set(['calf', 'thigh', 'ankle', 'shoulder']);
const MEDICAL_SCREENING_VALUES = new Set(MEDICAL_SCREENING_OPTIONS.map((opt) => opt.val));
const CARDIOMETABOLIC_FIELDS = ['cvd', 'metabolic', 'renal'];
const HIGH_INTENSITY_GOALS = new Set(['fat_loss', 'sport_return']);

const hasCardiometabolicCondition = () => CARDIOMETABOLIC_FIELDS.some((field) => wizardAnswers.exercise_medical_clearance?.[field] === true);

function normalizeMedicalScreeningState(source = {}) {
    const out = {};
    const raw = source && typeof source === 'object' ? source : {};
    const screeningFields = MEDICAL_SCREENING_OPTIONS.filter((opt) => opt.val !== 'none').map((opt) => opt.val);

    for (const field of screeningFields) {
        out[field] = raw[field] === true;
    }

    const hasPositive = screeningFields.some((field) => out[field] === true);
    // Objaw wygrywa z „żadna z powyższych”, a brak odpowiedzi zostaje brakiem odpowiedzi.
    out.none = raw.none === true && !hasPositive;

    return out;
}

const normalizeSavedLocations = (locations = []) => [...new Set(locations.map((loc) => (loc === 'cervical' ? 'neck' : loc)))];

// Rozpoznania ukryte dla nowych osób, ale z działającymi regułami. Zapisanych wcześniej nie zamieniamy, bo zniknęłaby ochrona kolana.
const KEPT_WHEN_SAVED = new Set(['acl_rehab', 'mcl_rehab', 'lcl_rehab']);
const normalizeSavedDiagnoses = (diagnoses = []) => [...new Set(diagnoses.map((d) => (APPROVED_DIAGNOSES.has(d) || KEPT_WHEN_SAVED.has(d) ? d : 'other')))];

// Przenosimy tylko rozpoznane choroby. Objawy wysiłkowe i odpowiedź „żadna” wymagają nowego zaznaczenia.
const getSavedCardiometabolicConditions = (clearance = {}) => normalizeMedicalScreeningState(
    Object.fromEntries(CARDIOMETABOLIC_FIELDS.map((field) => [field, clearance?.[field] === true]))
);

export function initWizard(forceStart = false) {
    if (!forceStart && (state.settings.onboardingCompleted || getActiveSafetyBlock())) return false;
    const saved = state.settings.wizardData || {};

    wizardAnswers = {
        screening_version: SCREENING_VERSION,
        health_data_consent: saved.health_data_consent || null,
        age_group: saved.age_group || '',
        health_conditions: saved.health_conditions || [],
        clinician_clearance: null,
        clinician_clearance_at: null,
        cleared_block_created_at: null,
        pain_locations: normalizeSavedLocations(saved.pain_locations),
        focus_locations: saved.focus_locations || [],
        pain_intensity: saved.pain_intensity !== undefined ? saved.pain_intensity : 0,
        pain_character: saved.pain_character || [],
        medical_diagnosis: normalizeSavedDiagnoses(saved.medical_diagnosis),
        red_flags: [], // objawy alarmowe zawsze pytamy od nowa
        symptom_onset: saved.symptom_onset || '',
        symptom_duration: saved.symptom_duration || '',
        symptom_trend: saved.symptom_trend || '',
        exercise_medical_clearance: getSavedCardiometabolicConditions(saved.exercise_medical_clearance),
        trigger_movements: saved.trigger_movements || [],
        relief_movements: saved.relief_movements || [],
        daily_impact: saved.daily_impact !== undefined ? saved.daily_impact : 0,
        work_type: saved.work_type || '',
        hobby: saved.hobby || [],
        equipment_available: [...new Set((saved.equipment_available || []).map(normalizeEquipment))],
        exercise_experience: saved.exercise_experience || '',
        schedule_pattern: saved.schedule_pattern || [1, 3, 5],
        target_session_duration_min: saved.target_session_duration_min || 30,
        session_component_weights: saved.session_component_weights || [],
        primary_goal: saved.primary_goal || '',
        secondary_goals: saved.secondary_goals || [],
        physical_restrictions: saved.physical_restrictions || [],
        current_activity_status: saved.current_activity_status || ''
    };

    wizardAnswers.hasPain = wizardAnswers.pain_locations.length > 0;

    let wizardScreen = document.getElementById('wizard-screen');
    if (!wizardScreen) {
        wizardScreen = document.createElement('section');
        wizardScreen.id = 'wizard-screen';
        wizardScreen.className = 'screen';
        document.querySelector('main').appendChild(wizardScreen);
        const wizardContainer = document.createElement('div');
        wizardContainer.id = 'wizard-container';
        wizardScreen.appendChild(wizardContainer);
    }

    document.querySelector('header').style.display = 'none';
    const bottomNav = document.getElementById('app-bottom-nav');
    if (bottomNav) bottomNav.style.display = 'none';

    wizardScreen.classList.add('active');
    currentStep = 0;
    renderStep();
    return true;
}

function closeWizardWithoutSaving() {
    const wizardScreen = document.getElementById('wizard-screen');
    if (wizardScreen) wizardScreen.classList.remove('active');
    document.querySelector('header').style.display = '';
    const bottomNav = document.getElementById('app-bottom-nav');
    if (bottomNav && window.innerWidth <= 768) bottomNav.style.display = 'flex';
    renderMainScreen();
}

const needsClinicianClearance = () => getActiveSafetyBlock() !== null
    || collectBlockingCodes({ ...wizardAnswers, clinician_clearance: false }).some((code) => CODES[code].clearable);

function getStepsToSkip() {
    const skipped = wizardAnswers.pain_locations.length === 0 ? ['p2', 'p3', 'p4c', 'p5', 'p6', 'p7'] : [];
    if (!needsClinicianClearance()) skipped.push('clearance');
    return skipped;
}

// Kończy kreator, gdy odpowiedzi wymagają najpierw pomocy lekarza.
function stopIfUnsafe(stepId) {
    const codes = collectBlockingCodes({ ...wizardAnswers, clinician_clearance: wizardAnswers.clinician_clearance === true });
    const blocking = stepId === 'clearance' ? codes : codes.filter((code) => !CODES[code].clearable);
    const isStillBlocked = stepId === 'clearance' && wizardAnswers.clinician_clearance === false && getActiveSafetyBlock() !== null;
    if (blocking.length === 0 && !isStillBlocked) return false;
    // Pomyłkowe zaznaczenie nie powinno wstrzymać konta.
    const labels = blocking.map((code) => `• ${CODES[code].label}`).join('\n');
    if (blocking.length > 0 && !confirm(`Zaznaczona odpowiedź:\n${labels}\n\nCzy to się zgadza?`)) return true;
    raiseSafetyBlock(blocking);
    closeWizardWithoutSaving();
    return true;
}

function calculateNextStep(current) {
    let next = current + 1;
    const skipIds = getStepsToSkip();
    while (next < STEPS.length && skipIds.includes(STEPS[next].id)) {
        resetSkippedStepData(STEPS[next].id);
        next++;
    }
    return next;
}

function calculatePrevStep(current) {
    let prev = current - 1;
    const skipIds = getStepsToSkip();
    while (prev >= 0 && skipIds.includes(STEPS[prev].id)) {
        prev--;
    }
    return prev;
}

function resetSkippedStepData(stepId) {
    switch (stepId) {
        case 'p2': wizardAnswers.pain_intensity = 0; break;
        case 'p3': wizardAnswers.pain_character = []; break;
        case 'clearance': wizardAnswers.clinician_clearance = false; wizardAnswers.clinician_clearance_at = null; wizardAnswers.cleared_block_created_at = null; break;
        case 'p4c': wizardAnswers.symptom_onset = ''; wizardAnswers.symptom_duration = ''; wizardAnswers.symptom_trend = ''; break;
        case 'p5': wizardAnswers.trigger_movements = []; break;
        case 'p6': wizardAnswers.relief_movements = []; break;
        case 'p7': wizardAnswers.daily_impact = 0; break;
    }
}

async function renderStep() {
    const container = document.getElementById('wizard-container');
    if (!container) return;
    container.innerHTML = '';

    const step = STEPS[currentStep];
    const progressPct = Math.round(((currentStep) / (STEPS.length - 1)) * 100);

    const closeBtn = document.createElement('button');
    closeBtn.id = 'wiz-close';
    closeBtn.className = 'wizard-close-btn';
    closeBtn.title = 'Zamknij';
    closeBtn.innerHTML = '<svg width="20" height="20"><use href="#icon-close"/></svg>';
    closeBtn.onclick = () => { if (confirm("Przerwać konfigurację? Postęp zostanie utracony.")) closeWizardWithoutSaving(); };
    container.appendChild(closeBtn);

    const content = document.createElement('div');
    content.className = 'wizard-content wizard-content-layout';
    content.style.height = '100%';
    content.style.overflow = 'hidden';

    const isIntro = step.id === 'start';
    const isProcessing = step.id === 'generating';
    let navHTML = '';

    if (!isProcessing) {
        navHTML = `
        <div class="wizard-nav wizard-nav-container ${isIntro ? 'single-btn' : ''}" style="flex-shrink: 0; padding-top: 10px;">
            ${!isIntro ? '<button id="wiz-prev" class="nav-btn">Wstecz</button>' : ''}
            <button id="wiz-next" class="action-btn">${step.id === 'summary' ? 'Generuj Plan' : 'Dalej'}</button>
        </div>`;
    }

    content.innerHTML = `
        <div class="wizard-progress-bar" style="flex-shrink: 0; margin-bottom: 10px;">
            <div class="wizard-progress-fill" style="width: ${progressPct}%;"></div>
        </div>
        <h2 class="wizard-step-title" style="flex-shrink: 0; font-size: 1.5rem; margin-bottom: 5px;">${step.title}</h2>
        <div id="step-body" class="wizard-body-layout" style="flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column;"></div>
        ${navHTML}
    `;

    container.appendChild(content);

    const bodyContainer = content.querySelector('#step-body');
    await step.render(bodyContainer);

    const prevBtn = content.querySelector('#wiz-prev');
    const nextBtn = content.querySelector('#wiz-next');

    if (prevBtn) prevBtn.onclick = () => {
        currentStep = calculatePrevStep(currentStep);
        renderStep();
    };

    if (nextBtn) nextBtn.onclick = () => {
        wizardAnswers.hasPain = wizardAnswers.pain_locations.length > 0;

        if (validateStep(step.id)) {
            if (stopIfUnsafe(step.id)) return;
            currentStep = calculateNextStep(currentStep);
            renderStep();
        } else {
            alert("Proszę wybrać przynajmniej jedną opcję, aby kontynuować.");
        }
    };
}

function validateStep(stepId) {
    switch (stepId) {
        case 'consent': return wizardAnswers.health_data_consent !== null;
        case 'about': return wizardAnswers.age_group !== '' && wizardAnswers.health_conditions.length > 0;
        case 'clearance': return wizardAnswers.clinician_clearance !== null;
        case 'p1': return (wizardAnswers.pain_locations.length > 0 || wizardAnswers.focus_locations.length > 0);
        case 'p3': return wizardAnswers.pain_locations.length === 0 || wizardAnswers.pain_character.length > 0;
        case 'p4': return wizardAnswers.medical_diagnosis.length > 0;
        case 'p4b': return hasExplicitRedFlagsAnswer();
        case 'p4c': return wizardAnswers.pain_locations.length === 0 || (wizardAnswers.symptom_onset !== '' && wizardAnswers.symptom_duration !== '' && wizardAnswers.symptom_trend !== '');
        case 'p4d': return hasExplicitMedicalScreeningAnswer();
        case 'p5': return wizardAnswers.pain_locations.length === 0 || wizardAnswers.trigger_movements.length > 0;
        case 'p6': return wizardAnswers.pain_locations.length === 0 || wizardAnswers.relief_movements.length > 0;
        case 'p8': return wizardAnswers.work_type !== '';
        case 'p9': return wizardAnswers.hobby.length > 0;
        case 'p10': return wizardAnswers.equipment_available.length > 0;
        case 'p11': return wizardAnswers.exercise_experience !== '';
        case 'p12': return wizardAnswers.schedule_pattern && wizardAnswers.schedule_pattern.length > 0;
        case 'p13': return wizardAnswers.session_component_weights.length > 0;
        case 'p14': return wizardAnswers.primary_goal !== '';
        case 'p15': return true;
        case 'p16': return wizardAnswers.physical_restrictions.length > 0;
        case 'p16b': return wizardAnswers.current_activity_status !== '';
        default: return true;
    }
}

function hasExplicitRedFlagsAnswer() {
    if (!Array.isArray(wizardAnswers.red_flags) || wizardAnswers.red_flags.length === 0) {
        return false;
    }

    return wizardAnswers.red_flags.some((flag) => RED_FLAG_VALUES.has(flag));
}

function renderIntro(c) { c.innerHTML = `<p class="wizard-step-desc">Zapytamy o ból, zdrowie, sprzęt i cele, a potem ułożymy plan ćwiczeń. Zajmie to kilka minut.<br><br>Aplikacja nie stawia diagnozy i nie zastępuje lekarza ani fizjoterapeuty.</p><div style="font-size:5rem; text-align:center; margin:2rem; animation: pulse-fade 2s infinite;">🧬</div>`; }

function renderConsent(c) {
    c.innerHTML = `
        <p class="wizard-step-desc">Do ułożenia planu potrzebujemy informacji o Twoim zdrowiu: bólu, rozpoznaniach, chorobach i samopoczuciu po treningu.</p>
        <p class="wizard-step-desc">Zapisujemy je na Twoim koncie. Zgodę możesz wycofać w każdej chwili, usuwając konto w Ustawieniach. Szczegóły: <a href="/privacy.html" target="_blank" rel="noopener">Polityka prywatności</a>.</p>
        <label class="check-row wizard-check-row">
            <input type="checkbox" id="health-consent" ${wizardAnswers.health_data_consent ? 'checked' : ''}>
            <span>Zgadzam się na przetwarzanie moich danych o zdrowiu w celu dobrania planu ćwiczeń.</span>
        </label>
        <p class="wizard-step-desc">Bez tej zgody nie ułożymy planu. Atlas ćwiczeń działa bez niej.</p>`;
    c.querySelector('#health-consent').addEventListener('change', (event) => {
        wizardAnswers.health_data_consent = event.target.checked
            ? { version: HEALTH_CONSENT_VERSION, accepted_at: new Date().toISOString() }
            : null;
    });
}

function renderAbout(c) {
    c.innerHTML = '<div id="about-age"></div><div id="about-conditions"></div>';
    renderSingleSelect(c.querySelector('#about-age'), 'Ile masz lat?', AGE_OPTIONS, 'age_group');
    renderMultiSelect(c.querySelector('#about-conditions'), 'Czy dotyczy Cię coś z tej listy?', HEALTH_CONDITION_OPTIONS, 'health_conditions');
}

function renderClearance(c) {
    c.innerHTML = `
        <p class="wizard-step-desc">Twoje odpowiedzi wymagają zgody lekarza na ćwiczenia. Czy lekarz ocenił te dolegliwości i zgodził się na ćwiczenia?</p>
        <div class="options-list">
            <div class="option-btn ${wizardAnswers.clinician_clearance === true ? 'selected' : ''}" data-clearance="yes">Tak, mam zgodę lekarza</div>
            <div class="option-btn ${wizardAnswers.clinician_clearance === false ? 'selected' : ''}" data-clearance="no">Nie albo nie wiem</div>
        </div>`;
    c.querySelectorAll('[data-clearance]').forEach((button) => {
        button.addEventListener('click', () => {
            wizardAnswers.clinician_clearance = button.dataset.clearance === 'yes';
            wizardAnswers.clinician_clearance_at = wizardAnswers.clinician_clearance ? new Date().toISOString() : null;
            wizardAnswers.cleared_block_created_at = wizardAnswers.clinician_clearance ? getActiveSafetyBlock()?.created_at || null : null;
            renderClearance(c);
        });
    });
}

async function renderP1(c) {
    const initialMode = (wizardAnswers.pain_locations.length === 0 && wizardAnswers.focus_locations.length > 0) ? 'focus' : 'pain';
    const isInitialPain = initialMode === 'pain';

    c.className = "p1-container wizard-body-layout";
    c.style.display = "flex";
    c.style.flexDirection = "column";
    c.style.height = "100%";
    c.style.overflow = "hidden";
    c.style.justifyContent = "space-between";

    c.innerHTML = `
        <div class="p1-svg-wrapper" style="flex: 1; min-height: 0; position: relative; display: flex; justify-content: center; align-items: center; padding-bottom: 10px;">
            <div id="svg-placeholder" style="height: 100%; width: 100%; display: flex; justify-content: center;">
                Ładowanie...
            </div>
        </div>

        <div class="p1-controls-panel" style="flex-shrink: 0; background: rgba(255,255,255,0.08); border-top: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 16px; margin-bottom: 5px;">
            <div class="p1-legend" style="display: flex; gap: 20px; justify-content: center; margin-bottom: 12px; font-size: 0.85rem; font-weight: 600;">
                <div style="display: flex; align-items: center; gap: 6px;">
                    <span style="width: 10px; height: 10px; background: var(--danger-color); border-radius: 50%; display: inline-block;"></span> 
                    Ból / Uraz
                </div>
                <div style="display: flex; align-items: center; gap: 6px;">
                    <span style="width: 10px; height: 10px; background: #3b82f6; border-radius: 50%; display: inline-block;"></span> 
                    Cel / Focus
                </div>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; background: rgba(0,0,0,0.2); padding: 8px 15px; border-radius: 12px;">
                <div id="tool-label" style="font-weight: 700; font-size: 0.95rem; color: #fff;">
                    ${isInitialPain ? '🖊️ Zaznaczam: BÓL' : '🖊️ Zaznaczam: CEL'}
                </div>
                
                <label class="switch-container" style="margin: 0;">
                    <div class="switch-wrapper">
                        <input type="checkbox" id="paint-tool-toggle" ${isInitialPain ? 'checked' : ''} class="switch-input">
                        <span class="slider-round"></span>
                        <span class="slider-knob"></span>
                    </div>
                </label>
            </div>
            
            <p style="text-align: center; font-size: 0.8rem; opacity: 0.6; margin: 8px 0 0 0;">
                Dotknij obszarów na modelu.
            </p>

            <button type="button" id="radiating-pain-btn" class="chip-toggle wide-chip" data-pain="sciatica">Ból schodzi z pleców do nogi</button>

            <div style="margin-top: 10px; display: flex; flex-direction: column; gap: 6px;">
                <div style="font-size: 0.8rem; opacity: 0.75; text-align: center;">Dodatkowe cele</div>
                <div id="focus-quick-goals" style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
                    <button type="button" class="chip-toggle" data-focus="core" style="padding:6px 10px; border-radius:999px; border:1px solid rgba(255,255,255,0.2); background:transparent; color:#fff;">Brzuch (core)</button>
                    <button type="button" class="chip-toggle" data-focus="glute" style="padding:6px 10px; border-radius:999px; border:1px solid rgba(255,255,255,0.2); background:transparent; color:#fff;">Pośladki</button>
                </div>
            </div>
        </div>
    `;

    const svgContent = `
    <svg viewBox="0 0 200 400" xmlns="http://www.w3.org/2000/svg"
         style="height: 100%; width: auto; max-width: 100%; display: block;" preserveAspectRatio="xMidYMid meet">
      <defs>
        <style>
          .zone {
            fill: rgba(255,255,255,0.05);
            stroke: rgba(255,255,255,0.3);
            stroke-width: 1;
            cursor: pointer;
            transition: all 0.2s;
          }
          .zone:hover { stroke: #fff; fill: rgba(255,255,255,0.15); }
        </style>
      </defs>
      <g opacity="0.3" pointer-events="none" fill="#fff">
         <circle cx="100" cy="38" r="20" />
         <path d="M92 58 h16 v15 h-16 z" />
         <path d="M100 74 C80 74 70 85 68 130 C70 180 70 200 78 220 C85 235 115 235 122 220 C130 200 130 180 132 130 C130 85 120 74 100 74" />
         <path d="M62 230 L90 230 L90 350 L75 350 L62 230" />
         <path d="M138 230 L110 230 L110 350 L125 350 L138 230" />
         <rect x="52" y="98" width="16" height="110" rx="5" />
         <rect x="132" y="98" width="16" height="110" rx="5" />
      </g>
      <g id="zones">
        <rect id="neck" class="zone" x="86" y="58" width="28" height="20" rx="5" data-val="neck" data-label="Szyja / kark"/>
        <circle id="shoulder_left" class="zone" cx="68" cy="98" r="10" data-val="shoulder" data-label="Bark L"/>
        <circle id="shoulder_right" class="zone" cx="132" cy="98" r="10" data-val="shoulder" data-label="Bark P"/>
        <path id="thoracic" class="zone" d="M80 85 C84 80 116 80 120 85 L116 145 C114 150 86 150 84 145 Z" data-label="Plecy (Góra)"/>
        <path id="low_back" class="zone" d="M84 148 C88 145 112 145 116 148 L114 185 C112 190 88 190 86 185 Z" data-label="Lędźwia"/>
        <path id="si_joint" class="zone" d="M100 188 L116 200 L100 215 L84 200 Z" data-label="Krzyż"/>
        <circle id="hip_left" class="zone" cx="74" cy="210" r="14" data-val="hip" data-label="Biodro L"/>
        <circle id="hip_right" class="zone" cx="126" cy="210" r="14" data-val="hip" data-label="Biodro P"/>
        <rect id="thigh_left" class="zone" x="65" y="228" width="22" height="42" rx="5" data-val="thigh" data-label="Udo L"/>
        <rect id="thigh_right" class="zone" x="113" y="228" width="22" height="42" rx="5" data-val="thigh" data-label="Udo P"/>
        <rect id="calf_left" class="zone" x="66" y="300" width="20" height="40" rx="5" data-val="calf" data-label="Łydka L"/>
        <rect id="calf_right" class="zone" x="114" y="300" width="20" height="40" rx="5" data-val="calf" data-label="Łydka P"/>
        <circle id="knee_left" class="zone" cx="76" cy="285" r="12" data-val="knee" data-label="Kolano L"/>
        <circle id="knee_right" class="zone" cx="124" cy="285" r="12" data-val="knee" data-label="Kolano P"/>
        <circle id="ankle_left" class="zone" cx="76" cy="352" r="10" data-val="ankle" data-label="Kostka L"/>
        <circle id="ankle_right" class="zone" cx="124" cy="352" r="10" data-val="ankle" data-label="Kostka P"/>
      </g>
    </svg>`;

    document.getElementById('svg-placeholder').innerHTML = svgContent;

    const updateVisuals = () => {
        c.querySelectorAll('.zone').forEach(el => {
            el.classList.remove('pain', 'focus');
            const val = el.dataset.val || el.id;

            if (wizardAnswers.pain_locations.includes(val)) {
                el.classList.add('pain');
            } else if (wizardAnswers.focus_locations.includes(val)) {
                el.classList.add('focus');
            }
        });

        c.querySelectorAll('.chip-toggle').forEach(btn => {
            const isPain = Boolean(btn.dataset.pain);
            const active = isPain
                ? wizardAnswers.pain_locations.includes(btn.dataset.pain)
                : wizardAnswers.focus_locations.includes(btn.dataset.focus);
            const activeColor = isPain ? 'var(--danger-color)' : '#3b82f6';
            btn.style.background = active ? activeColor : 'transparent';
            btn.style.borderColor = active ? activeColor : 'rgba(255,255,255,0.2)';
        });
    };

    updateVisuals();

    const toggle = c.querySelector('#paint-tool-toggle');
    const label = c.querySelector('#tool-label');

    toggle.addEventListener('change', (e) => {
        label.textContent = e.target.checked ? '🖊️ Zaznaczam: BÓL' : '🖊️ Zaznaczam: CEL';
        label.style.color = e.target.checked ? 'var(--danger-color)' : '#3b82f6';
    });
    
    label.style.color = toggle.checked ? 'var(--danger-color)' : '#3b82f6';

    c.querySelectorAll('.zone').forEach(el => {
        el.addEventListener('click', () => {
            const val = el.dataset.val || el.id;
            const currentMode = toggle.checked ? 'pain' : 'focus';

            if (currentMode === 'pain') {
                if (wizardAnswers.pain_locations.includes(val)) {
                    wizardAnswers.pain_locations = wizardAnswers.pain_locations.filter(x => x !== val);
                } else {
                    wizardAnswers.pain_locations.push(val);
                    wizardAnswers.focus_locations = wizardAnswers.focus_locations.filter(x => x !== val);
                }
            } else if (!PAIN_ONLY_ZONES.has(val)) {
                if (wizardAnswers.focus_locations.includes(val)) {
                    wizardAnswers.focus_locations = wizardAnswers.focus_locations.filter(x => x !== val);
                } else {
                    wizardAnswers.focus_locations.push(val);
                    wizardAnswers.pain_locations = wizardAnswers.pain_locations.filter(x => x !== val);
                }
            }
            updateVisuals();
        });
    });

    c.querySelector('#radiating-pain-btn').addEventListener('click', () => {
        const isSelected = wizardAnswers.pain_locations.includes('sciatica');
        wizardAnswers.pain_locations = isSelected
            ? wizardAnswers.pain_locations.filter(x => x !== 'sciatica')
            : [...wizardAnswers.pain_locations, 'sciatica'];
        updateVisuals();
    });

    c.querySelectorAll('.chip-toggle[data-focus]').forEach(btn => {
        btn.addEventListener('click', () => {
            const val = btn.dataset.focus;
            if (!val) return;
            if (wizardAnswers.focus_locations.includes(val)) {
                wizardAnswers.focus_locations = wizardAnswers.focus_locations.filter(x => x !== val);
            } else {
                wizardAnswers.focus_locations.push(val);
            }
            updateVisuals();
        });
    });
}

function renderP2(c) {
    c.innerHTML = `
        <p class="wizard-step-desc">Nasilenie objawów (0-10)</p>
        <div class="pain-display-container">
            <div id="pain-val-display" class="pain-value-large">${wizardAnswers.pain_intensity}</div>
            <div class="pain-slider-wrapper">
                <input type="range" min="0" max="10" value="${wizardAnswers.pain_intensity}" style="width:100%;" id="pain-slider">
                <div class="pain-labels" style="display: flex; justify-content: space-between; width: 100%; margin-top: 5px; font-size: 0.8rem; opacity: 0.8; font-weight: 500;">
                    <span>🙂 Brak</span>
                    <span style="color: #ef4444;">😫 Ekstremalny</span>
                </div>
            </div>
        </div>`;
    c.querySelector('#pain-slider').addEventListener('input', (e) => {
        wizardAnswers.pain_intensity = parseInt(e.target.value);
        c.querySelector('#pain-val-display').textContent = wizardAnswers.pain_intensity;
    });
}

function renderP3(c) { renderMultiSelect(c, 'Jakie objawy dominują?', [{ val: 'sharp', label: '🔪 Ostry / Kłujący' }, { val: 'dull', label: '🪨 Tępy / Uciskający' }, { val: 'burning', label: '🔥 Palący' }, { val: 'stiffness', label: '🪵 Sztywność' }, { val: 'radiating', label: '⚡ Promieniujący' }, { val: 'numbness', label: '🧊 Mrowienie' }], 'pain_character'); }

function renderP4(c) {
    const savedDiagnoses = new Set(normalizeSavedDiagnoses(state.settings.wizardData?.medical_diagnosis));
    const options = MEDICAL_DIAGNOSIS_OPTIONS.filter((opt) => APPROVED_DIAGNOSES.has(opt.val) || savedDiagnoses.has(opt.val));
    const hint = '<p class="wizard-step-desc">Zaznacz tylko rozpoznania postawione przez lekarza lub fizjoterapeutę. Jeżeli Twojego nie ma na liście, wybierz „Inne rozpoznanie”. Plan powstanie wtedy na podstawie objawów, a dobór ćwiczeń omów ze specjalistą.</p>';
    renderMultiSelect(c, 'Czy masz rozpoznanie od specjalisty?', options, 'medical_diagnosis', hint);
}


function renderP4b(c) {
    const relevant = new Set([...getRedFlagsForLocations(wizardAnswers.pain_locations), 'none']);
    wizardAnswers.red_flags = wizardAnswers.red_flags.filter((flag) => relevant.has(flag));
    renderMultiSelect(c, 'Czy masz teraz któryś z tych objawów?', RED_FLAG_OPTIONS.filter((opt) => relevant.has(opt.val)), 'red_flags');
}


function renderP4c(c) {
    c.innerHTML = `
        <p class="wizard-step-desc">Ustalmy przebieg objawów (bez stawiania diagnozy).</p>
        <div style="display:flex; flex-direction:column; gap:16px;">
            <div class="form-group">
                <label style="display:block; margin-bottom:8px;">Początek objawów</label>
                <div id="symptom-onset" class="options-list"></div>
            </div>
            <div class="form-group">
                <label style="display:block; margin-bottom:8px;">Czas trwania</label>
                <div id="symptom-duration" class="options-list"></div>
            </div>
            <div class="form-group">
                <label style="display:block; margin-bottom:8px;">Kierunek zmian</label>
                <div id="symptom-trend" class="options-list"></div>
            </div>
        </div>
    `;

    const renderSingleInline = (containerId, key, options) => {
        const list = c.querySelector(containerId);
        options.forEach((opt) => {
            const btn = document.createElement('div');
            btn.className = `option-btn ${wizardAnswers[key] === opt.val ? 'selected' : ''}`;
            btn.textContent = opt.label;
            btn.addEventListener('click', () => {
                list.querySelectorAll('.option-btn').forEach((el) => el.classList.remove('selected'));
                btn.classList.add('selected');
                wizardAnswers[key] = opt.val;
            });
            list.appendChild(btn);
        });
    };

    renderSingleInline('#symptom-onset', 'symptom_onset', [
        { val: 'sudden', label: 'Nagły' },
        { val: 'post_traumatic', label: 'Po urazie' },
        { val: 'gradual', label: 'Stopniowy' }
    ]);

    renderSingleInline('#symptom-duration', 'symptom_duration', [
        { val: 'lt_6_weeks', label: '< 6 tygodni' },
        { val: 'w6_12_weeks', label: '6–12 tygodni' },
        { val: 'gt_12_weeks', label: '> 12 tygodni' }
    ]);

    renderSingleInline('#symptom-trend', 'symptom_trend', [
        { val: 'improving', label: 'Poprawa' },
        { val: 'stable', label: 'Bez zmian' },
        { val: 'worsening', label: 'Pogorszenie' }
    ]);
}


function hasExplicitMedicalScreeningAnswer() {
    const clearance = wizardAnswers.exercise_medical_clearance;
    if (!clearance || typeof clearance !== 'object') return false;

    const known = Object.keys(clearance).filter((key) => MEDICAL_SCREENING_VALUES.has(key));
    if (known.length === 0) return false;

    if (clearance.none === true) {
        return known.every((key) => key === 'none' || clearance[key] === false);
    }

    return known.some((key) => key !== 'none' && clearance[key] === true);
}

function renderP4d(c) {
    c.innerHTML = '<p class="wizard-step-desc">Zaznacz wszystko, co Cię dotyczy. Od tego zależy dozwolona intensywność ćwiczeń.</p><div class="options-list" id="medical-screening-list"></div>';
    const list = c.querySelector('#medical-screening-list');

    wizardAnswers.exercise_medical_clearance = normalizeMedicalScreeningState(wizardAnswers.exercise_medical_clearance);

    MEDICAL_SCREENING_OPTIONS.forEach((opt) => {
        const btn = document.createElement('div');
        const selected = wizardAnswers.exercise_medical_clearance[opt.val] === true;
        btn.className = `option-btn ${selected ? 'selected' : ''}`;
        btn.textContent = opt.label;

        btn.addEventListener('click', () => {
            if (opt.val === 'none') {
                const makeSelected = wizardAnswers.exercise_medical_clearance.none !== true;
                wizardAnswers.exercise_medical_clearance = {};
                if (makeSelected) {
                    wizardAnswers.exercise_medical_clearance.none = true;
                    MEDICAL_SCREENING_OPTIONS.forEach((entry) => {
                        if (entry.val !== 'none') wizardAnswers.exercise_medical_clearance[entry.val] = false;
                    });
                }
            } else {
                wizardAnswers.exercise_medical_clearance.none = false;
                const prev = wizardAnswers.exercise_medical_clearance[opt.val] === true;
                wizardAnswers.exercise_medical_clearance[opt.val] = !prev;
            }
            renderP4d(c);
        });

        list.appendChild(btn);
    });
}

function renderP5(c) { renderMultiSelect(c, 'Kiedy ból się NASILA?', [{ val: 'bending_forward', label: 'Pochylanie do przodu' }, { val: 'bending_backward', label: 'Odchylanie w tył' }, { val: 'twisting', label: 'Skręty tułowia' }, { val: 'sitting', label: 'Długie siedzenie' }, { val: 'standing', label: 'Długie stanie' }, { val: 'walking', label: 'Chodzenie' }, { val: 'lying_back', label: 'Leżenie na plecach' }], 'trigger_movements'); }
function renderP6(c) { renderMultiSelect(c, 'Co przynosi ULGĘ?', [{ val: 'bending_forward', label: 'Lekki skłon / Zwinięcie' }, { val: 'bending_backward', label: 'Wyprostowanie' }, { val: 'lying_knees_bent', label: 'Leżenie z ugiętymi nogami' }, { val: 'walking', label: 'Rozchodzenie' }, { val: 'rest', label: 'Odpoczynek' }], 'relief_movements'); }

function renderP7(c) {
    c.innerHTML = `
        <p class="wizard-step-desc">Wpływ bólu na życie (0-10)</p>
        <div class="pain-display-container">
            <div id="impact-val-display" class="pain-value-large" style="color:var(--primary-color)">${wizardAnswers.daily_impact}</div>
            <div class="pain-slider-wrapper">
                <input type="range" min="0" max="10" value="${wizardAnswers.daily_impact}" style="width:100%;" id="impact-slider">
                <div class="pain-labels" style="display: flex; justify-content: space-between; width: 100%; margin-top: 5px; font-size: 0.8rem; opacity: 0.8; font-weight: 500;">
                    <span>Brak wpływu</span>
                    <span>Paraliżujący</span>
                </div>
            </div>
        </div>`;
    c.querySelector('#impact-slider').addEventListener('input', (e) => {
        wizardAnswers.daily_impact = parseInt(e.target.value);
        c.querySelector('#impact-val-display').textContent = wizardAnswers.daily_impact;
    });
}

function renderP8(c) { renderSingleSelect(c, 'Twój typowy dzień?', [{ val: 'sedentary', label: '🪑 Siedzący (Biuro)' }, { val: 'standing', label: '🧍 Stojący' }, { val: 'physical', label: '💪 Fizyczny' }, { val: 'mixed', label: '🔄 Mieszany' }], 'work_type'); }
function renderP9(c) { renderMultiSelect(c, 'Twoje aktywności?', HOBBY_OPTIONS, 'hobby'); }

function renderP10(c) {
    const available = ['none', ...getUniqueEquipment(Object.values(state.exerciseLibrary || {}))];
    c.innerHTML = '<p class="wizard-step-desc">Co masz pod ręką?</p><div class="equipment-grid"></div>';
    const grid = c.querySelector('.equipment-grid');
    available.forEach((name) => {
        const isSelected = wizardAnswers.equipment_available.includes(name);
        const card = document.createElement('div');
        card.className = `eq-card ${isSelected ? 'selected' : ''}`;
        card.innerHTML = `<span class="eq-name">${name === 'none' ? 'Nic z tej listy' : getEquipmentLabel(name)}</span>`;
        card.addEventListener('click', () => {
            const others = wizardAnswers.equipment_available.filter((item) => item !== name && item !== 'none');
            wizardAnswers.equipment_available = isSelected ? others : (name === 'none' ? ['none'] : [...others, name]);
            renderP10(c);
        });
        grid.appendChild(card);
    });
}

function renderP11(c) { renderSingleSelect(c, 'Doświadczenie w treningu?', [{ val: 'none', label: 'Początkujący (0)' }, { val: 'occasional', label: 'Okazjonalne' }, { val: 'regular', label: 'Regularne (2+/tydz)' }, { val: 'advanced', label: 'Zaawansowane' }], 'exercise_experience'); }

function renderP12(c) {
    const days = [
        { label: 'Pn', val: 1 },
        { label: 'Wt', val: 2 },
        { label: 'Śr', val: 3 },
        { label: 'Cz', val: 4 },
        { label: 'Pt', val: 5 },
        { label: 'So', val: 6 },
        { label: 'Nd', val: 0 }
    ];

    let pattern = wizardAnswers.schedule_pattern || [];
    if (pattern.length === 0) pattern = [1, 3, 5];

    c.innerHTML = `
        <p class="wizard-step-desc">W które dni chcesz ćwiczyć?</p>
        <div class="p12-wrapper">
            <div class="day-selector-container">
                ${days.map(d => `
                    <div class="day-toggle ${pattern.includes(d.val) ? 'active' : ''}" data-val="${d.val}">
                        ${d.label}
                    </div>
                `).join('')}
            </div>
            <div class="wizard-step-hint">
                Wybrano: <strong id="days-count">${pattern.length}</strong> dni w tygodniu
            </div>
            <div class="form-group p12-slider-group">
                <label class="p12-label-row">
                    <span>Czas na sesję:</span>
                    <span id="dur-disp" class="dur-display">${wizardAnswers.target_session_duration_min} min</span>
                </label>
                <input type="range" min="15" max="60" step="5" value="${wizardAnswers.target_session_duration_min}" id="dur-slider" style="width: 100%;">
            </div>
        </div>
    `;

    const toggles = c.querySelectorAll('.day-toggle');
    const countDisplay = c.querySelector('#days-count');

    toggles.forEach(toggle => {
        toggle.addEventListener('click', () => {
            const val = parseInt(toggle.dataset.val);
            if (pattern.includes(val)) {
                pattern = pattern.filter(d => d !== val);
                toggle.classList.remove('active');
            } else {
                pattern.push(val);
                toggle.classList.add('active');
            }
            pattern.sort();
            wizardAnswers.schedule_pattern = pattern;
            countDisplay.textContent = pattern.length;
        });
    });

    c.querySelector('#dur-slider').addEventListener('input', (e) => {
        wizardAnswers.target_session_duration_min = parseInt(e.target.value);
        c.querySelector('#dur-disp').textContent = e.target.value + " min";
    });
}

function renderP13(c) {
    if (hasCardiometabolicCondition()) wizardAnswers.session_component_weights = wizardAnswers.session_component_weights.filter((item) => item !== 'conditioning');
    renderMultiSelect(c, 'Priorytety treningowe?', [
        { val: 'mobility', label: '🤸 Mobilność' },
        { val: 'stability', label: '🧱 Stabilizacja' },
        { val: 'strength', label: '💪 Siła' },
        { val: 'conditioning', label: '🔥 Kondycja' },
        { val: 'breathing', label: '🌬️ Oddech' }
    ].filter((opt) => opt.val !== 'conditioning' || !hasCardiometabolicCondition()), 'session_component_weights');
}

function renderP14(c) {
    if (hasCardiometabolicCondition() && HIGH_INTENSITY_GOALS.has(wizardAnswers.primary_goal)) wizardAnswers.primary_goal = '';
    renderSingleSelect(c, 'Główny cel?', [
        { val: 'pain_relief', label: '💊 Redukcja bólu' },
        { val: 'fat_loss', label: '🔥 Redukcja tłuszczu' },
        { val: 'prevention', label: '🛡️ Zapobieganie' },
        { val: 'mobility', label: '🤸 Sprawność' },
        { val: 'sport_return', label: '🏆 Powrót do sportu' }
    ].filter((opt) => !hasCardiometabolicCondition() || !HIGH_INTENSITY_GOALS.has(opt.val)), 'primary_goal');
}

function renderP15(c) {
    renderMultiSelect(c, 'Cele dodatkowe? (opcjonalnie)', [
        { val: 'posture', label: 'Prosta postawa' },
        { val: 'core_side', label: 'Boczne mięśnie brzucha' },
        { val: 'energy', label: 'Więcej energii' },
        { val: 'strength', label: 'Siła ogólna' },
        { val: 'flexibility', label: 'Elastyczność' }
    ], 'secondary_goals');
}

function renderP16(c) {
    renderMultiSelect(c, 'Ograniczenia?', RESTRICTION_OPTIONS, 'physical_restrictions');
}

function renderP16b(c) {
    renderSingleSelect(c, 'Jaki jest Twój aktualny poziom regularnej aktywności fizycznej?', [
        { val: 'inactive', label: '🛋️ Nie ćwiczę regularnie' },
        { val: 'light_regular', label: '🚶 Lekka regularna aktywność' },
        { val: 'regular_moderate', label: '🏃 Regularna umiarkowana aktywność' },
        { val: 'regular_vigorous', label: '🏋️ Regularna intensywna aktywność' }
    ], 'current_activity_status');
}

const LOCATION_LABELS = {
    neck: 'szyja / kark', thoracic: 'plecy (góra)', low_back: 'lędźwie', si_joint: 'okolica krzyżowa', hip: 'biodro',
    sciatica: 'ból schodzący do nogi', thigh: 'udo', knee: 'kolano', calf: 'łydka', ankle: 'kostka', shoulder: 'bark',
    core: 'brzuch', glute: 'pośladki'
};
const GOAL_LABELS = {
    pain_relief: 'Redukcja bólu', fat_loss: 'Redukcja tłuszczu', prevention: 'Zapobieganie', mobility: 'Sprawność',
    sport_return: 'Powrót do sportu', strength: 'Siła'
};
const ACTIVITY_LABELS = {
    inactive: 'brak regularnej', light_regular: 'lekka regularna', regular_moderate: 'umiarkowana regularna', regular_vigorous: 'intensywna regularna'
};
const formatLocations = (locations) => locations.map((loc) => LOCATION_LABELS[loc] || loc).join(', ');

function renderSummary(c) {
    const painCount = wizardAnswers.pain_locations.length;
    const focusCount = wizardAnswers.focus_locations.length;

    let painSection = '';
    if (painCount > 0) {
        painSection = `
            <li style="color:var(--danger-color)">🔴 <strong>Objawy:</strong> ${formatLocations(wizardAnswers.pain_locations)}</li>
            <li>🤕 <strong>Nasilenie objawów:</strong> ${wizardAnswers.pain_intensity}/10</li>
        `;
    } else {
        painSection = `<li>✅ <strong>Objawy:</strong> Brak</li>`;
    }

    let focusSection = '';
    if (focusCount > 0) {
        focusSection = `<li style="color:#3b82f6">🔵 <strong>Cel:</strong> ${formatLocations(wizardAnswers.focus_locations)}</li>`;
    }

    const dayLabels = { 1: 'Pn', 2: 'Wt', 3: 'Śr', 4: 'Cz', 5: 'Pt', 6: 'So', 0: 'Nd' };
    const pattern = wizardAnswers.schedule_pattern || [];
    const formattedDays = pattern.map(d => dayLabels[d]).join(', ');

    const oldGoal = state.settings.wizardData?.primary_goal;
    const newGoal = wizardAnswers.primary_goal;
    const isGoalChanged = state.settings.onboardingCompleted && oldGoal && oldGoal !== newGoal;

    let warningHTML = '';
    if (isGoalChanged) {
        warningHTML = `
        <div class="wizard-warning-box">
            <div class="warning-icon">⚠️</div>
            <div class="warning-content">
                <strong>Zmiana Celu Głównego</strong>
                <p>Zmieniasz cel z <span class="old-goal">${GOAL_LABELS[oldGoal] || oldGoal}</span> na <span class="new-goal">${GOAL_LABELS[newGoal] || newGoal}</span>.</p>
                <p class="warning-sub">Twój obecny cykl treningowy (Faza i Liczniki) zostanie zresetowany, aby zbudować nową, bezpieczną progresję.</p>
            </div>
        </div>`;
    }

    c.innerHTML = `
    <div class="summary-box">
        <h3 class="summary-title">Analiza odpowiedzi</h3>
        <ul class="summary-list">
            ${painSection}
            ${focusSection}
            <li>🛠️ <strong>Sprzęt:</strong> ${formatEquipmentList([{ equipment: wizardAnswers.equipment_available }])}</li>
            <li>🎯 <strong>Główny cel:</strong> ${GOAL_LABELS[wizardAnswers.primary_goal] || wizardAnswers.primary_goal}</li>
            <li>🏃 <strong>Aktualna aktywność:</strong> ${ACTIVITY_LABELS[wizardAnswers.current_activity_status] || 'Brak odpowiedzi'}</li>
            <li>📅 <strong>Dni:</strong> ${formattedDays || 'Brak'}</li>
            <li>⏱️ <strong>Czas:</strong> ${wizardAnswers.target_session_duration_min} min</li>
            ${hasCardiometabolicCondition() ? '<li>🫀 <strong>Intensywność:</strong> plan bez ćwiczeń mocno podnoszących tętno</li>' : ''}
        </ul>

        ${warningHTML}

        <p class="summary-footer">Na podstawie odpowiedzi system dobierze plan ćwiczeń do Twojego kalendarza i preferencji.</p>
    </div>`;
}

async function renderProcessing(c) {
    c.innerHTML = `
        <div class="processing-container">
            <div class="processing-spinner"></div>
            <div id="console-output" class="processing-log">Przetwarzanie danych...</div>
        </div>`;
    
    // ZMIANA: Usunięcie "Gotowe!" z fałszywej pętli
    const logs = [
        "Analiza odpowiedzi...",
        "Weryfikacja ograniczeń bezpieczeństwa...",
        "Dobór planu ćwiczeń...",
        "Wysyłanie zapytania..."
    ];
    
    const consoleDiv = c.querySelector('#console-output');
    let delay = 0;
    
    logs.forEach((log, index) => {
        setTimeout(() => {
            consoleDiv.textContent = log;
            if (index === logs.length - 1) { 
                setTimeout(() => finalizeGeneration(consoleDiv), 500); 
            }
        }, delay);
        delay += 800;
    });
}

async function finalizeGeneration(consoleDiv) {
    try {
        const payload = {
            ...wizardAnswers,
            wizard_completed_at: new Date().toISOString(),
            secondsPerRep: state.settings.secondsPerRep || 6,
            restBetweenSets: state.settings.restBetweenSets || 30,
            restBetweenExercises: state.settings.restBetweenExercises || 30
        };

        // ZMIANA: Aktualizacja UI w trakcie czekania na serwer
        if(consoleDiv) consoleDiv.textContent = "Generowanie planu ćwiczeń...";

        await dataStore.generateDynamicPlan(payload);
        
        // ZMIANA: Sukces wyświetlany dopiero po zakończeniu requestu
        if(consoleDiv) {
            consoleDiv.textContent = "✅ Plan utworzony pomyślnie!";
            consoleDiv.style.color = "var(--success-color)";
        }

        // Opóźnienie zamknięcia, aby user zobaczył sukces
        setTimeout(() => {
            closeWizardWithoutSaving();
        }, 1500);

    } catch (e) {
        if (e.body?.safety_block) { closeWizardWithoutSaving(); return; }
        alert(e.body?.message || "Nie udało się ułożyć planu. Sprawdź połączenie i spróbuj ponownie.");
        currentStep--;
        renderStep();
    }
}

function renderMultiSelect(container, question, options, key, hintHtml = '') {
    container.innerHTML = `<p class="wizard-step-desc">${question}</p>${hintHtml}<div class="options-list"></div>`;
    const list = container.querySelector('.options-list');

    options.forEach(opt => {
        const isSel = wizardAnswers[key].includes(opt.val);
        const btn = document.createElement('div');
        btn.className = `option-btn ${isSel ? 'selected' : ''}`;
        btn.textContent = opt.label;

        btn.addEventListener('click', () => {
            const isNoneOpt = opt.val === 'none';

            if (isNoneOpt) {
                const wasSelected = btn.classList.contains('selected');
                list.querySelectorAll('.option-btn').forEach(b => b.classList.remove('selected'));
                wizardAnswers[key] = [];
                if (!wasSelected) {
                    btn.classList.add('selected');
                    wizardAnswers[key].push('none');
                }
                return;
            }

            wizardAnswers[key] = wizardAnswers[key].filter(x => x !== 'none');
            const noneOption = Array.from(list.querySelectorAll('.option-btn')).find(b => b.textContent.includes('Brak') || b.textContent.includes('Żadna'));
            if (noneOption) noneOption.classList.remove('selected');

            btn.classList.toggle('selected');
            if (btn.classList.contains('selected')) wizardAnswers[key].push(opt.val);
            else wizardAnswers[key] = wizardAnswers[key].filter(x => x !== opt.val);
        });

        list.appendChild(btn);
    });
}

function renderSingleSelect(container, question, options, key) { container.innerHTML = `<p class="wizard-step-desc">${question}</p><div class="options-list"></div>`; const list = container.querySelector('.options-list'); options.forEach(opt => { const isSel = wizardAnswers[key] === opt.val; const btn = document.createElement('div'); btn.className = `option-btn ${isSel ? 'selected' : ''}`; btn.textContent = opt.label; btn.addEventListener('click', () => { container.querySelectorAll('.option-btn').forEach(b => b.classList.remove('selected')); btn.classList.add('selected'); wizardAnswers[key] = opt.val; }); list.appendChild(btn); }); }
