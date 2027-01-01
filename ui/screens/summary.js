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
import { getSendPreference, isGarminEnabled, sendAfterTraining, setSendPreference } from '../garminSync.js';

let sessionAffinityDeltas = {};
let sessionDifficultyRatings = {};
let exercisesToBlock = new Set();
const SCORE_LIKE = 15;
const SCORE_DISLIKE = -30;
const MAX_ACCEPTED_PAIN = 5; // jak PAIN_CONFIG.maxPainDuring.green na serwerze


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

    const renderLogs = (exercises) => {
        return exercises.map(ex => {
            const id = ex.exerciseId || ex.id;
            const pref = state.userPreferences[id] || { score: 0 };
            const baseScore = pref.score || 0;
            let displayName = ex.name.replace(/\s*\((Lewa|Prawa)\)/gi, '').trim();

            let scoreColor = '#666';
            let scorePrefix = '';
            if (baseScore >= 75) { scoreColor = 'var(--gold-color)'; scorePrefix = '👑 '; }
            else if (baseScore > 0) { scoreColor = 'var(--success-color)'; scorePrefix = '+'; }
            else if (baseScore < 0) { scoreColor = 'var(--danger-color)'; }

            const deviationButtonsHtml = `
            <div class="difficulty-deviation-group">
                <button type="button" class="deviation-btn easy" data-type="easy" title="Za łatwe (RIR 4+)">⬆️ Łatwe</button>
                <button type="button" class="deviation-btn hard" data-type="hard" title="Za trudne (RIR 0-1)">⬇️ Trudne</button>
            </div>`;

            const blockButtonHtml = '<button type="button" class="block-exercise-btn" aria-pressed="false">🚫 Nie pokazuj więcej</button>';

            if (ex.isSkipped) {
                return `
            <div class="rating-card" data-id="${id}">
                <div class="rating-card-main">
                    <div class="rating-info">
                        <div class="rating-name">${displayName}</div>
                        <div class="rating-score-row">Pominięte</div>
                    </div>
                    <div class="summary-actions-container">${blockButtonHtml}</div>
                </div>
            </div>`;
            }

            // --- GENEROWANIE TABELI SERII ---
            const setsHtml = ex.sets.map((setLog, index) => {
                const duration = setLog.duration || 0;
                let timeStr = '-';
                if (duration > 0) {
                    const m = Math.floor(duration / 60);
                    const s = duration % 60;
                    timeStr = m > 0 ? `${m}m ${s}s` : `${s}s`;
                }
                const isUnilateral = setLog.name.includes('(Lewa)') || setLog.name.includes('(Prawa)');
                const setLabel = isUnilateral 
                    ? (setLog.name.includes('Lewa') ? 'L' : 'P')
                    : (index + 1);

                return `
                    <div class="set-row">
                        <div class="set-cell num">${setLabel}</div>
                        <div class="set-cell target">${setLog.reps_or_time}</div>
                        <div class="set-cell time">${timeStr}</div>
                    </div>
                `;
            }).join('');

            return `
            <div class="rating-card" data-id="${id}" data-unique-id="${ex.uniqueId}" data-base-score="${baseScore}">
                <div class="rating-card-main">
                    <div class="rating-info">
                        <div class="rating-name">${displayName}</div>
                        <div class="rating-score-row">
                            <span class="rating-score-display" style="font-weight:700; color:${scoreColor}; transition:color 0.2s;">
                                <span class="current-score-val">${scorePrefix}${baseScore}</span>
                            </span>
                            <span style="font-size:0.7rem; color:#94a3b8; margin-left:6px;">
                                ${ex.sets.length} ${ex.sets.length === 1 ? 'seria' : (ex.sets.length < 5 ? 'serie' : 'serii')}
                            </span>
                        </div>
                    </div>

                    <div class="summary-actions-container">
                        ${deviationButtonsHtml}

                        <div class="btn-group-affinity">
                            <button type="button" class="rate-btn affinity-btn" data-action="like" title="Lubię to (+15 Affinity)">👍</button>
                            <button type="button" class="rate-btn affinity-btn" data-action="dislike" title="Nie lubię (-30 Affinity)">👎</button>
                        </div>
                    </div>
                </div>
                
                <!-- NOWA SEKCJA STATYSTYK -->
                <div class="set-breakdown-container">
                    ${setsHtml}
                    ${blockButtonHtml}
                </div>
            </div>
            `;
        }).join('');
    };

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
                    „Trudne” ogranicza dawkę w kolejnych treningach, „Łatwe” pozwala ją utrzymać albo zwiększyć. Kciuki decydują, jak często ćwiczenie wraca.
                    „Nie pokazuj więcej” usuwa je z planu; cofniesz to w Atlasie.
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
        const blockBtn = e.target.closest('.block-exercise-btn');
        if (blockBtn) {
            const isBlocked = blockBtn.classList.toggle('active');
            blockBtn.setAttribute('aria-pressed', String(isBlocked));
            const { id } = blockBtn.closest('.rating-card').dataset;
            if (isBlocked) exercisesToBlock.add(id);
            else exercisesToBlock.delete(id);
            return;
        }

        const deviationBtn = e.target.closest('.deviation-btn');
        if (deviationBtn) {
            e.preventDefault();
            e.stopPropagation();

            const container = deviationBtn.closest('.difficulty-deviation-group');
            const card = deviationBtn.closest('.rating-card');
            // Zmieniamy pobieranie ID: interesuje nas exerciseId dla wszystkich serii
            const exerciseId = card.dataset.id;
            const type = deviationBtn.dataset.type;
            const isActive = deviationBtn.classList.contains('active');

            // Znajdź WSZYSTKIE logi dla tego ćwiczenia w sesji
            const logEntries = state.sessionLog.filter(l => (l.exerciseId === exerciseId || l.id === exerciseId) && l.status === 'completed');
            if (logEntries.length === 0) return;

            if (isActive) {
                // Cofnięta ocena = brak oceny
                logEntries.forEach(logEntry => {
                    logEntry.tech = null;
                    logEntry.rir = null;
                    logEntry.rating = null;
                    logEntry.inferred = false;
                    logEntry.difficultyDeviation = null;
                });
                sessionDifficultyRatings[exerciseId] = mapDifficultySelectionToRating(null);
                container.querySelectorAll('.deviation-btn').forEach(btn => btn.classList.remove('active'));
            } else {
                // Ustaw odchylenie dla wszystkich serii
                let newTech, newRir, newRating;
                if (type === 'easy') { newTech = 10; newRir = 4; newRating = 'good'; }
                else if (type === 'hard') { newTech = 6; newRir = 0; newRating = 'hard'; }

                logEntries.forEach(logEntry => {
                    logEntry.tech = newTech;
                    logEntry.rir = newRir;
                    logEntry.rating = newRating;
                    logEntry.inferred = false;
                    logEntry.difficultyDeviation = type;
                });

                sessionDifficultyRatings[exerciseId] = mapDifficultySelectionToRating(type);

                container.querySelectorAll('.deviation-btn').forEach(btn => btn.classList.remove('active'));
                deviationBtn.classList.add('active');
            }
        }
    });

    formContainer.querySelectorAll('.rating-card').forEach(card => {
        const id = card.dataset.id;
        const baseScore = parseInt(card.dataset.baseScore, 10);
        const scoreDisplay = card.querySelector('.current-score-val');
        const scoreContainer = card.querySelector('.rating-score-display');

        const updateVisuals = () => {
            const delta = sessionAffinityDeltas[id] || 0;
            const newScore = Math.max(-100, Math.min(100, baseScore + delta));
            let color = '#666'; let prefix = '';
            if (newScore >= 75) { color = 'var(--gold-color)'; prefix = '👑 '; }
            else if (newScore > 0) { color = 'var(--success-color)'; prefix = '+'; }
            else if (newScore < 0) { color = 'var(--danger-color)'; }
            scoreDisplay.textContent = `${prefix}${newScore}`;
            scoreContainer.style.color = color;
            card.querySelectorAll('.affinity-btn').forEach(btn => btn.classList.remove('active'));
            if (delta === SCORE_LIKE) card.querySelector('[data-action="like"]').classList.add('active');
            if (delta === SCORE_DISLIKE) card.querySelector('[data-action="dislike"]').classList.add('active');
        };

        card.querySelectorAll('.affinity-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const action = btn.dataset.action;
                const currentDelta = sessionAffinityDeltas[id] || 0;
                if (action === 'like') sessionAffinityDeltas[id] = (currentDelta === SCORE_LIKE) ? 0 : SCORE_LIKE;
                else if (action === 'dislike') sessionAffinityDeltas[id] = (currentDelta === SCORE_DISLIKE) ? 0 : SCORE_DISLIKE;
                updateVisuals();
            });
        });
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
