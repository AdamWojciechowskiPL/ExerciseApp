'use strict';

const { pool, getUserIdFromEvent } = require('./_auth-helper.js');
const { calculateFatigueProfile } = require('./_fatigue-calculator.js');
const { normalizeLowerSet } = require('./_pain-taxonomy.js');
const { CANONICAL, normalizeWizardPayload } = require('./_wizard-canonical.js');
const {
    initializePhaseState,
    resolveActivePhase,
    applySuggestedUpdate,
    applyGoalChangePolicy
} = require('./_phase-manager.js');
const { getPhaseConfig, pickTargetSessions } = require('./_phase-catalog.js');

const {
    safeJsonParse,
    hasPositiveMedicalScreening,
    hasHardStopMedicalScreening,
    hasConditionalMedicalScreening,
    isActivityInsufficientForHighIntensity,
    isHighIntensityIntent,
    isCautiousOnlyIntent,
    validateGeneratePlanRequest
} = require('./generate-plan/request-validation.js');
const { fetchPlanGenerationData } = require('./generate-plan/repositories.js');
const {
    buildDynamicCategoryWeights,
    scoreExercise,
    selectMicrocycleAnchors,
    deriveFamilyKey,
    analyzePainResponse,
    analyzeRpeTrend,
    calculateScoreComponents
} = require('./generate-plan/scoring.js');
const {
    normalizeExerciseRow,
    safeBuildUserContext,
    validateExerciseRecord,
    filterExerciseCandidates
} = require('./generate-plan/candidate-filtering.js');
const { prescribeForExercise } = require('./generate-plan/prescription.js');
const { buildRollingPlan } = require('./generate-plan/plan-builder.js');
const { validateAndCorrectPlan } = require('./generate-plan/plan-validator.js');
const { mergeSafetyBlocks } = require('../../shared/clinical-core/triage.js');

const PLAN_DAYS = 7;
const NO_SAFE_EXERCISES_MESSAGE = 'Przy tych odpowiedziach nie mamy wystarczająco wielu bezpiecznych ćwiczeń. Umów wizytę u fizjoterapeuty albo lekarza. Jeżeli ból się zmieni, wypełnij ankietę ponownie.';
const UPSERT_SETTINGS = 'INSERT INTO user_settings (user_id, settings) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET settings = EXCLUDED.settings';

const jsonResponse = (statusCode, body) => ({ statusCode, body: JSON.stringify(body) });

function logDebugRanking({ candidates, diagnostics }, { userData, ctx, cWeights, preferencesMap, phaseContext, fatigueProfile }) {
    const state = {
        usedIds: new Set(), weeklyUsage: new Map(), weeklyFamilyUsage: new Map(),
        sessionCategoryUsage: new Map(), sessionFamilyUsage: new Map(), preferencesMap
    };
    const ranking = candidates.map((ex) => {
        const breakdown = calculateScoreComponents(ex, 'main', userData, ctx, cWeights, state, ctx.painZoneSet, phaseContext, fatigueProfile);
        return { id: ex.id, name: ex.name, cat: ex.category_id, w_main: breakdown.finalScore, breakdown };
    }).sort((a, b) => b.w_main - a.w_main);

    console.log('=== CLINICAL FILTER DIAGNOSTICS ===');
    console.log(JSON.stringify(diagnostics, null, 2));
    console.log('=== CLINICALLY ALLOWED EXERCISES & WEIGHTS ===');
    console.log(JSON.stringify(ranking, null, 2));
}

// Objawy alarmowe zapisujemy zawsze, aby dotychczasowy plan też został wstrzymany.
async function persistSafetyBlock(userId, safetyBlock) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const res = await client.query('SELECT settings FROM user_settings WHERE user_id = $1 FOR UPDATE', [userId]);
        const settings = res.rows[0]?.settings || {};
        settings.safety_block = mergeSafetyBlocks(settings.safety_block, safetyBlock);
        await client.query(UPSERT_SETTINGS, [userId, JSON.stringify(settings)]);
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally { client.release(); }
}

// Konta sprzed nowych pytań mogą odświeżać plan; nowe konto musi na nie odpowiedzieć.
// Zgoda lekarza dotyczy konkretnej blokady, wskazanej jej datą. Nowy objaw zmienia datę, więc stara zgoda go nie obejmuje.
function isBlockCleared(userData, safetyBlock) {
    return userData.clinician_clearance === true && userData.cleared_block_created_at === safetyBlock.created_at;
}

// Między odczytem a zapisem na koncie mogła pojawić się nowa blokada albo zmiana ustawień.
async function savePlan(client, userId, { plan, userData, phaseState, isLegacyScreening, painAnswersAt }) {
    try {
        await client.query('BEGIN');
        const res = await client.query('SELECT settings FROM user_settings WHERE user_id = $1 FOR UPDATE', [userId]);
        const settings = res.rows[0]?.settings || {};
        const problem = findScreeningProblem(settings, userData, isLegacyScreening);
        if (problem) {
            await client.query('ROLLBACK');
            return problem;
        }
        Object.assign(settings, {
            dynamicPlanData: plan, planMode: 'dynamic', onboardingCompleted: true, wizardData: userData, phase_manager: phaseState, safety_block: null,
            pain_answers_at: painAnswersAt
        });
        await client.query(UPSERT_SETTINGS, [userId, JSON.stringify(settings)]);
        await client.query('COMMIT');
        return null;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    }
}

// Datę zgody ustala serwer; odświeżenie planu zachowuje datę pierwszej zgody na tę samą wersję.
function recordConsent(stored, incoming) {
    if (stored?.version === incoming.version && stored.accepted_at) return stored;
    return { version: incoming.version, accepted_at: new Date().toISOString() };
}

function findScreeningProblem(settings, userData, isLegacyScreening) {
    if (settings.safety_block && (isLegacyScreening || !isBlockCleared(userData, settings.safety_block))) {
        return { error: 'SAFETY_BLOCK_ACTIVE', status: 'ineligible_for_plan', safety_block: settings.safety_block };
    }
    const hasLegacyProfile = Boolean(settings.wizardData) && !settings.wizardData.screening_version;
    if (isLegacyScreening && !hasLegacyProfile) return { error: 'SCREENING_UPDATE_REQUIRED', field: 'screening_version' };
    return null;
}

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') return { statusCode: 405 };

    let userId;
    try { userId = await getUserIdFromEvent(event); } catch (e) { return { statusCode: 401 }; }

    const requestValidation = validateGeneratePlanRequest(event, {
        normalizeWizardPayload,
        normalizeLowerSet,
        CANONICAL
    });
    if (requestValidation.safetyBlock) {
        // Błąd zapisu nie może ukryć zalecenia; przeglądarka trzyma też własną kopię blokady.
        try { await persistSafetyBlock(userId, requestValidation.safetyBlock); } catch (e) { console.error('[PlanGen] Safety block not persisted:', e.message); }
    }
    if (!requestValidation.ok) return requestValidation.response;

    const { userData, isLegacyScreening } = requestValidation;

    const client = await pool.connect();
    try {
        const generationData = await fetchPlanGenerationData(client, userId, userData, {
            normalizeExerciseRow,
            safeBuildUserContext,
            analyzeRpeTrend,
            analyzePainResponse,
            calculateFatigueProfile
        });

        const {
            exercises,
            ctx,
            preferencesMap,
            historyMap,
            progressionMap,
            paceMap,
            rpeData,
            painData,
            fatigueProfile,
            painAnswersAt
        } = generationData;

        const settings = generationData.settings || {};
        const screeningProblem = findScreeningProblem(settings, userData, isLegacyScreening);
        if (screeningProblem) return jsonResponse(422, screeningProblem);

        if (!isLegacyScreening) userData.health_data_consent = recordConsent(settings.wizardData?.health_data_consent, userData.health_data_consent);

        let phaseState = settings.phase_manager;

        if (!phaseState) { phaseState = initializePhaseState(userData.primary_goal, userData); }
        else { phaseState = applyGoalChangePolicy(phaseState, userData.primary_goal, userData); }

        const safetyCtx = {
            isSeverePain: ctx.isSevere, painStatus: painData.painStatus,
            fatigueScore: fatigueProfile.fatigueScoreNow, fatigueThresholdEnter: fatigueProfile.fatigueThresholdEnter, fatigueThresholdExit: fatigueProfile.fatigueThresholdExit,
            monotony7d: fatigueProfile.isMonotonyRelevant ? fatigueProfile.monotony7d : 1.0,
            strain7d: fatigueProfile.isMonotonyRelevant ? fatigueProfile.strain7d : 0,
            p85_strain_56d: fatigueProfile.p85_strain_56d,
            lastFeedbackValue: rpeData.lastFeedback?.value, lastFeedbackType: rpeData.lastFeedback?.type
        };

        const resolved = resolveActivePhase(phaseState, safetyCtx);
        if (resolved.suggestedUpdate) { phaseState = applySuggestedUpdate(phaseState, resolved.suggestedUpdate); }

        let sessionsCompleted = phaseState.current_phase_stats?.sessions_completed || 0;
        let targetSessions = phaseState.current_phase_stats?.target_sessions || 12;
        if (resolved.isOverride) {
            sessionsCompleted = phaseState.override?.stats?.sessions_completed || 0;
            targetSessions = pickTargetSessions(resolved.activePhaseId, userData);
            // Lżejszy tryb kończy poprawa, a nie licznik; plan musi obejmować cały tydzień.
            targetSessions = Math.max(targetSessions, sessionsCompleted + PLAN_DAYS);
        }

        const phaseContext = {
            phaseId: resolved.activePhaseId, isOverride: resolved.isOverride,
            config: getPhaseConfig(resolved.activePhaseId), sessionsCompleted: sessionsCompleted, targetSessions: targetSessions,
            isSoftProgression: phaseState.current_phase_stats?.is_soft_progression || false, spiralDifficultyBias: phaseState.spiral?.base_difficulty_bias || 0,
            romProfile: phaseState.rom_profile || null
        };

        console.log(`[PlanGen] Phase: ${phaseContext.phaseId} (override: ${phaseContext.isOverride})`);

        const cWeights = buildDynamicCategoryWeights(exercises, userData, ctx);
        rpeData.volumeModifier = rpeData.volumeModifier * painData.painModifier;

        const isDebugMode = String(event.queryStringParameters?.debug || '').toLowerCase() === 'true';
        const filterResult = filterExerciseCandidates(exercises, userData, ctx, fatigueProfile, rpeData, { debug: isDebugMode });
        const candidates = isDebugMode ? filterResult.candidates : filterResult;
        if (isDebugMode) logDebugRanking(filterResult, { userData, ctx, cWeights, preferencesMap, phaseContext, fatigueProfile });

        if (candidates.length < 5) return jsonResponse(400, { error: 'NO_SAFE_EXERCISES', message: NO_SAFE_EXERCISES_MESSAGE });

        const plan = buildRollingPlan(
            candidates, cWeights, userData, ctx, userId, historyMap, preferencesMap,
            paceMap, fatigueProfile, rpeData, progressionMap, phaseContext,
            phaseContext.sessionsCompleted, phaseContext.targetSessions
        );
        validateAndCorrectPlan(plan, phaseContext);

        const newProblem = await savePlan(client, userId, { plan, userData, phaseState, isLegacyScreening, painAnswersAt });
        if (newProblem) return jsonResponse(422, newProblem);

        return { statusCode: 200, body: JSON.stringify({ plan, phaseContext, phaseManager: phaseState }) };
    } catch (e) {
        console.error(e);
        return { statusCode: 500 };
    } finally { client.release(); }
};

module.exports.validateExerciseRecord = validateExerciseRecord;
module.exports.prescribeForExercise = prescribeForExercise;
module.exports.normalizeExerciseRow = normalizeExerciseRow;
module.exports.buildDynamicCategoryWeights = buildDynamicCategoryWeights;
module.exports.scoreExercise = scoreExercise;
module.exports.safeBuildUserContext = safeBuildUserContext;
module.exports.deriveFamilyKey = deriveFamilyKey;
module.exports.selectMicrocycleAnchors = selectMicrocycleAnchors;
module.exports.analyzePainResponse = analyzePainResponse;
module.exports.filterExerciseCandidates = filterExerciseCandidates;
module.exports.safeJsonParse = safeJsonParse;
module.exports.hasPositiveMedicalScreening = hasPositiveMedicalScreening;
module.exports.hasHardStopMedicalScreening = hasHardStopMedicalScreening;
module.exports.hasConditionalMedicalScreening = hasConditionalMedicalScreening;
module.exports.isActivityInsufficientForHighIntensity = isActivityInsufficientForHighIntensity;
module.exports.isHighIntensityIntent = isHighIntensityIntent;
module.exports.isCautiousOnlyIntent = isCautiousOnlyIntent;
