import { state } from '../../state.js';
import { screens } from '../../dom.js';
import { navigateTo, showLoader, hideLoader } from '../core.js';
import dataStore from '../../dataStore.js';
import { askAboutProposal, renderLimitChangesModal, renderPhaseTransitionModal, renderRewardModal } from '../modals.js';
import { getIsCasting, sendShowIdle } from '../../cast.js';
import { clearSessionBackup } from '../../sessionRecovery.js';
import { checkNewBadges } from '../../gamification.js';
import { mapDifficultySelectionToRating, buildExerciseDifficultyRatingsPayload } from '../../shared/exercise-difficulty-rating.mjs';
import { buildExerciseRatingsPayload } from '../../shared/summary-feedback-payload.mjs';
import { buildPainFeedback, generatePainScaleHTML, readPainScale, refreshPlan } from '../painCheck.js';
import { shouldRefreshPlanForPain } from '../../clinicalContext.js';
import { difficultyOf, getChoice, plainExerciseName, renderDoseHTML, renderRatingHTML, setChoice } from '../exerciseReport.js';
import { getSendPreference, isGarminEnabled, sendAfterTraining, setSendPreference } from '../garminSync.js';

let sessionAffinityDeltas = {};
let sessionDifficultyRatings = {};
let exercisesToBlock = new Set();
const SCORE_LIKE = 15;
const SCORE_DISLIKE = -30;
const MAX_ACCEPTED_PAIN = 5; // jak PAIN_CONFIG.maxPainDuring.green na serwerze


const LOG_BY_DIFFICULTY = {
    easy: { tech: 10, rir: 4, rating: 'good', difficultyDeviation: 'easy' },
    ok: { tech: null, rir: null, rating: null, difficultyDeviation: null },
    hard: { tech: 6, rir: 0, rating: 'hard', difficultyDeviation: 'hard' }
};

/** Ocena dotyczy całego ćwiczenia, więc trafia do wszystkich jego serii. */
function rateDifficulty(card, value) {
    const { id } = card.dataset;
    state.sessionLog
        .filter((log) => (log.exerciseId === id || log.id === id) && log.status === 'completed')
        .forEach((log) => Object.assign(log, LOG_BY_DIFFICULTY[value], { inferred: false }));
    sessionDifficultyRatings[id] = mapDifficultySelectionToRating(value);
    setChoice(card, 'difficulty', value);
}

function chooseFrequency(card, value) {
    const { id } = card.dataset;
    sessionAffinityDeltas[id] = { like: SCORE_LIKE, dislike: SCORE_DISLIKE }[value] || 0;
    if (value === 'never') exercisesToBlock.add(id);
    else exercisesToBlock.delete(id);
    setChoice(card, 'frequency', value);
}

export const renderSummaryScreen = () => {
    if (getIsCasting()) sendShowIdle();

    let trainingTitle = "Trening";
    if (state.todaysDynamicPlan && state.todaysDynamicPlan.type === 'protocol') {
        trainingTitle = state.todaysDynamicPlan.title;
    } else {
        const activePlan = state.settings.dynamicPlanData;
        const daysList = activePlan?.days || [];
        const trainingDay = daysList.find(d => d.dayNumber === state.currentTrainingDayId);
        trainingTitle = trainingDay ? trainingDay.title : "Trening";
    }

    sessionAffinityDeltas = {};
    sessionDifficultyRatings = {};
    exercisesToBlock = new Set();

    const summaryScreen = screens.summary;

    const workLogs = (state.sessionLog || []).filter(l => !l.isRest && ['completed', 'skipped'].includes(l.status));
    const hasData = workLogs.length > 0;
    // --- GRUPOWANIE SERII PO ĆWICZENIU ---
    const groupedExercises = workLogs.reduce((acc, log) => {
        const id = log.exerciseId || log.id;
        if (!acc[id]) {
            acc[id] = {
                ...log, // Kopiujemy dane ogólne z pierwszej napotkanej serii
                sets: []
            };
        }
        acc[id].sets.push(log);
        return acc;
    }, {});

    const groupedArray = Object.values(groupedExercises).map((ex) => {
        const completedSets = ex.sets.filter(l => l.status === 'completed');
        // Ćwiczenie pominięte w całości też można usunąć z planu.
        return completedSets.length > 0 ? { ...ex, sets: completedSets } : { ...ex, isSkipped: true };
    });

    const renderLogs = (exercises) => exercises.map((ex) => {
        const id = ex.exerciseId || ex.id;
        const difficulty = ex.isSkipped ? undefined : difficultyOf(ex.sets[0]);
        // Po powrocie do formularza ocena jest już w serii, więc musi też trafić do zapisu.
        if (difficulty && difficulty !== 'ok') sessionDifficultyRatings[id] = mapDifficultySelectionToRating(difficulty);
        return `
            <div class="rating-card" data-id="${id}">
                <div class="rating-name">${plainExerciseName(ex.name)}</div>
                ${ex.isSkipped ? '<p class="exercise-skipped">Pominięte</p>' : renderDoseHTML(ex.sets)}
                ${renderRatingHTML({ difficulty, neverMessage: 'Po zapisaniu ćwiczenie zniknie z planu. Przywrócisz je w Atlasie.' })}
            </div>`;
    }).join('');

    let contentHtml = '';
    if (hasData) {
        contentHtml = `
            <div class="ratings-list">
                ${renderLogs(groupedArray)}
            </div>
        `;
    } else {
        contentHtml = '<p class="empty-state">Brak wykonanych ćwiczeń do oceny.</p>';
    }

    const garminHtml = isGarminEnabled() ? `
            <label class="garmin-checkbox" for="garmin-sync-checkbox">
                <input type="checkbox" id="garmin-sync-checkbox" ${getSendPreference() ? 'checked' : ''}>
                <span>Wyślij trening do Garmin Connect</span>
            </label>` : '';

    summaryScreen.innerHTML = `
        <h2 id="summary-title" style="margin-bottom:0.5rem">${trainingTitle}</h2>
        <p style="opacity:0.6; font-size:0.9rem; margin-top:0;">Podsumowanie sesji</p>
        <form id="summary-form">
            ${generatePainScaleHTML('max-pain', 'Najsilniejszy ból podczas treningu')}
            <p id="summary-error" class="form-error" role="alert"></p>
            <div class="form-group" style="margin-top:1.5rem;">
                <label style="display:block; margin-bottom:5px; font-weight:700;">Raport Ćwiczeń</label>
                <p style="font-size:0.8rem; color:#666; margin-bottom:10px;">
                    „Za trudne” zmniejsza dawkę w kolejnych treningach, „Za łatwe” pozwala ją utrzymać lub zwiększyć.
                    „Nigdy” usuwa ćwiczenie z planu; cofniesz to w Atlasie.
                </p>
                ${contentHtml}
            </div>
            <div class="form-group" style="margin-top:2rem;">
                <label for="general-notes">Notatki:</label>
                <textarea id="general-notes" rows="2" placeholder="Jak poszło?"></textarea>
            </div>
            ${garminHtml}
            <button type="submit" class="action-btn" style="margin-top:1.5rem;">Zapisz i Zakończ</button>
        </form>
    `;

    // --- EVENT LISTENERS ---

    const formContainer = summaryScreen.querySelector('#summary-form');

    formContainer.querySelector('#garmin-sync-checkbox')?.addEventListener('change', (e) => setSendPreference(e.target.checked));

    formContainer.addEventListener('click', (e) => {
        const button = e.target.closest('.rating-choice');
        if (!button) return;
        const card = button.closest('.rating-card');
        const { kind, value } = button.dataset;
        if (kind === 'difficulty') rateDifficulty(card, value);
        else chooseFrequency(card, getChoice(card, 'frequency') === value ? null : value);
    });

    formContainer.removeEventListener('submit', handleSummarySubmit);
    formContainer.addEventListener('submit', handleSummarySubmit);

    navigateTo('summary');
};

/** Trening jest już zapisany, więc błąd w tym miejscu nie może cofnąć użytkownika do formularza. */
async function applyAnswersToPlan({ limitChanges = [], proposals = [] }) {
    const failed = [];
    for (const exerciseId of exercisesToBlock) {
        try {
            await dataStore.addToBlacklist(exerciseId);
        } catch (error) {
            console.error('Blacklisting failed:', error);
            failed.push(state.exerciseLibrary[exerciseId]?.name || exerciseId);
        }
    }
    if (failed.length > 0) alert(`Nie udało się usunąć z planu: ${failed.join(', ')}. Zrób to w Atlasie.`);

    const isStillUsed = ({ exerciseId }) => !exercisesToBlock.has(exerciseId);
    hideLoader();
    const changes = limitChanges.filter(isStillUsed);
    if (changes.length > 0) await renderLimitChangesModal(changes);

    for (const proposal of proposals.filter(isStillUsed)) {
        const isAccepted = await askAboutProposal(proposal);
        showLoader();
        try {
            await dataStore.answerProposal(proposal, isAccepted);
        } catch (error) {
            console.error('Saving the answer failed:', error);
            hideLoader();
            if (isAccepted) alert(`Nie udało się zapisać zmiany dla: ${proposal.name}. Plan zostaje bez niej.`);
        }
        hideLoader();
    }
    showLoader();
}

export async function handleSummarySubmit(e) {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn.disabled) return;

    const maxPain = readPainScale(e.target, 'max-pain');
    if (maxPain === null) {
        e.target.querySelector('#summary-error').textContent = 'Zaznacz ból od 0 do 10. Bez tej odpowiedzi nie dobierzemy kolejnych obciążeń.';
        e.target.querySelector('.pain-scale').scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Zapisywanie...";
    showLoader();

    const ratingCards = e.target.querySelectorAll('.rating-card');
    const exerciseIds = Array.from(ratingCards).map(card => card.dataset.id);
    const ratingsArray = buildExerciseRatingsPayload(sessionAffinityDeltas, exerciseIds);
    const difficultyRatingsArray = buildExerciseDifficultyRatingsPayload(sessionDifficultyRatings);

    const now = new Date();
    const durationSeconds = Math.round(Math.max(0, now - state.sessionStartTime - (state.totalPausedTime || 0)) / 1000);

    let planId = state.settings.activePlanId;
    if (state.todaysDynamicPlan && state.todaysDynamicPlan.type === 'protocol') {
        planId = state.todaysDynamicPlan.id;
    } else if (state.settings.dynamicPlanData?.id) {
        planId = state.settings.dynamicPlanData.id;
    }

    const title = document.getElementById('summary-title').textContent;

    const sessionPayload = {
        sessionId: Date.now(),
        planId: planId,
        trainingDayId: state.currentTrainingDayId,
        trainingTitle: title,
        status: 'completed',
        feedback: buildPainFeedback(maxPain),
        exerciseRatings: ratingsArray,
        exerciseDifficultyRatings: difficultyRatingsArray,
        notes: document.getElementById('general-notes').value,
        startedAt: state.sessionStartTime.toISOString(),
        completedAt: now.toISOString(),
        sessionLog: state.sessionLog,
        netDurationSeconds: durationSeconds
    };

    const shouldSendToGarmin = !!document.getElementById('garmin-sync-checkbox')?.checked;

    try {
        const response = await dataStore.saveSession(sessionPayload);
        clearSessionBackup();
        if (shouldSendToGarmin && response?.sessionId) sendAfterTraining(response.sessionId, sessionPayload.startedAt);

        await dataStore.loadRecentHistory(7);
        if (state.todaysDynamicPlan?.type === 'protocol') state.todaysDynamicPlan = null;

        const oldStats = { ...state.userStats };

        if (response?.newStats) state.userStats = { ...state.userStats, ...response.newStats };

        const pm = state.settings.phase_manager;
        if (pm && !response?.phaseUpdate) {
            if (pm.override && pm.override.mode) {
                pm.override.stats.sessions_completed++;
            } else if (pm.current_phase_stats) {
                pm.current_phase_stats.sessions_completed++;
            }
        }

        // Odpowiedzi przed przeliczeniem planu, żeby nowy plan już je uwzględniał.
        await applyAnswersToPlan(response || {});

        // Plan przeliczamy po silnym bólu, a także po dobrej sesji, gdy bieżący plan jest jeszcze złagodzony.
        if (maxPain > MAX_ACCEPTED_PAIN || shouldRefreshPlanForPain('green')) await refreshPlan();

        state.currentTrainingDate = null;
        state.sessionLog = [];
        state.isPaused = false;

        Object.entries(sessionAffinityDeltas).forEach(([id, delta]) => {
            if (state.userPreferences[id]) {
                let s = state.userPreferences[id].score || 0;
                s = Math.max(-100, Math.min(100, s + delta));
                state.userPreferences[id].score = s;
            }
        });

        difficultyRatingsArray.forEach(r => {
            if (!state.userPreferences[r.exerciseId]) state.userPreferences[r.exerciseId] = {};
            state.userPreferences[r.exerciseId].difficulty = r.difficultyRating;
            state.userPreferences[r.exerciseId].difficultyRating = r.difficultyRating;
        });

        const finalizeProcess = async () => {
            hideLoader();
            const { renderMainScreen } = await import('/ui/screens/dashboard.js');
            navigateTo('main');
            renderMainScreen();
        };
        const checkRpeAndNavigate = async () => {
            await finalizeProcess();
        };

        const checkAchievements = async () => {
            const unlockedBadges = checkNewBadges(oldStats, state.userStats);
            if (unlockedBadges.length > 0) {
                for (const badge of unlockedBadges) {
                    await new Promise(resolve => {
                        renderRewardModal(badge, resolve);
                    });
                }
            }
        };

        const checkPhaseTransition = async () => {
            if (response && response.phaseUpdate) {
                if (state.settings.phase_manager) {
                    state.settings.phase_manager.current_phase_stats.phase_id = response.phaseUpdate.newPhaseId;
                    state.settings.phase_manager.current_phase_stats.sessions_completed = 0;
                    if (state.settings.phase_manager.override) state.settings.phase_manager.override.mode = null;
                }
                hideLoader();
                await new Promise(resolve => renderPhaseTransitionModal(response.phaseUpdate, resolve));
            } else {
                hideLoader();
            }

            await checkAchievements();
            checkRpeAndNavigate();
        };

        checkPhaseTransition();

    } catch (error) {
        console.error(error);
        hideLoader();
        alert("Błąd zapisu.");
        submitBtn.disabled = false;
        submitBtn.textContent = "Zapisz i Zakończ";
    }
}
