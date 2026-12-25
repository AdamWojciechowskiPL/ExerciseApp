'use strict';

const { collectBlockingCodes, buildSafetyBlock } = require('../../../shared/clinical-core/triage.js');

const SCREENING_VERSION = 2;
// Zgoda na inną treść niż bieżąca nie wystarcza. Po zmianie tekstu w ui/wizard.js trzeba podnieść obie wersje.
const HEALTH_CONSENT_VERSION = 1;

const HIGH_INTENSITY_PRIMARY_GOALS = new Set(['fat_loss', 'sport_return']);
const CAUTIOUS_PRIMARY_GOALS = new Set(['mobility', 'pain_relief', 'prevention']);
const HARD_STOP_MEDICAL_SCREENING_FIELDS = new Set([
    'chest_pain_exertional',
    'syncope_exertional',
    'dyspnea_disproportionate',
    'recent_cardiac_event',
    'uncontrolled_hypertension'
]);
const CONDITIONAL_MEDICAL_SCREENING_FIELDS = new Set(['cvd', 'metabolic', 'renal']);
const HIGH_INTENSITY_ACTIVITY_BLOCK_LIST = new Set(['inactive', 'light_regular']);

function safeJsonParse(body) {
    if (!body) return {};
    try { return JSON.parse(body); } catch (e) { return null; }
}

function hasPositiveMedicalScreening(clearance = {}) {
    if (!clearance || typeof clearance !== 'object') return false;
    for (const [key, value] of Object.entries(clearance)) {
        if (key === 'none') continue;
        if (value === true) return true;
    }
    return false;
}

function hasHardStopMedicalScreening(clearance = {}) {
    if (!clearance || typeof clearance !== 'object') return false;
    for (const field of HARD_STOP_MEDICAL_SCREENING_FIELDS) {
        if (clearance[field] === true) return true;
    }
    return false;
}

function hasConditionalMedicalScreening(clearance = {}) {
    if (!clearance || typeof clearance !== 'object') return false;
    for (const field of CONDITIONAL_MEDICAL_SCREENING_FIELDS) {
        if (clearance[field] === true) return true;
    }
    return false;
}

function isActivityInsufficientForHighIntensity(userData = {}) {
    const status = String(userData.current_activity_status || '').toLowerCase();
    return HIGH_INTENSITY_ACTIVITY_BLOCK_LIST.has(status);
}

function isHighIntensityIntent(userData = {}) {
    const goal = String(userData.primary_goal || '').toLowerCase();
    const componentWeights = Array.isArray(userData.session_component_weights)
        ? userData.session_component_weights.map((v) => String(v || '').toLowerCase())
        : [];
    const focusLocs = Array.isArray(userData.focus_locations)
        ? userData.focus_locations.map((v) => String(v || '').toLowerCase())
        : [];
    return HIGH_INTENSITY_PRIMARY_GOALS.has(goal)
        || componentWeights.includes('conditioning')
        || focusLocs.includes('metabolic');
}

function isCautiousOnlyIntent(userData = {}) {
    const goal = String(userData.primary_goal || '').toLowerCase();
    const componentWeights = Array.isArray(userData.session_component_weights)
        ? userData.session_component_weights.map((v) => String(v || '').toLowerCase())
        : [];
    const focusLocs = Array.isArray(userData.focus_locations)
        ? userData.focus_locations.map((v) => String(v || '').toLowerCase())
        : [];
    const hasConditioning = componentWeights.includes('conditioning');
    const hasMetabolicFocus = focusLocs.includes('metabolic');
    return CAUTIOUS_PRIMARY_GOALS.has(goal) && !hasConditioning && !hasMetabolicFocus;
}

function missingAnswer(error, field) {
    return { ok: false, response: { statusCode: 422, body: JSON.stringify({ error, field }) } };
}

function ineligible(codes, userData) {
    const isExertional = hasHardStopMedicalScreening(userData.exercise_medical_clearance);
    const hasRedFlag = (userData.red_flags || []).some((flag) => flag !== 'none');
    const safetyBlock = buildSafetyBlock(codes);
    return {
        ok: false,
        safetyBlock,
        response: {
            statusCode: 422,
            body: JSON.stringify({
                error: hasRedFlag ? 'RED_FLAGS_HARD_STOP' : (isExertional ? 'MEDICAL_SCREENING_HARD_STOP' : 'MEDICAL_CLEARANCE_REQUIRED'),
                status: 'ineligible_for_plan',
                safety_block: safetyBlock,
                message: 'Plan nie został przygotowany. Najpierw potrzebna jest ocena lekarza.'
            })
        }
    };
}

function hasValidConsent(consent) {
    return consent?.version === HEALTH_CONSENT_VERSION && !Number.isNaN(Date.parse(consent.accepted_at));
}

function validateGeneratePlanRequest(event, { normalizeWizardPayload, normalizeLowerSet, CANONICAL }) {
    if (event.httpMethod !== 'POST') return { ok: false, response: { statusCode: 405 } };

    const parsedUserData = safeJsonParse(event.body);
    if (!parsedUserData) return { ok: false, response: { statusCode: 400 } };

    const userData = normalizeWizardPayload(parsedUserData);

    const redFlagsRaw = parsedUserData?.red_flags;
    if (redFlagsRaw !== undefined && !Array.isArray(redFlagsRaw)) {
        return { ok: false, response: { statusCode: 400, body: JSON.stringify({ error: 'INVALID_RED_FLAGS_PAYLOAD' }) } };
    }

    const allowedRedFlags = new Set((CANONICAL.red_flags || []).map((flag) => String(flag).toLowerCase()));
    for (const flag of normalizeLowerSet(redFlagsRaw)) {
        if (!allowedRedFlags.has(flag)) {
            return { ok: false, response: { statusCode: 400, body: JSON.stringify({ error: 'INVALID_RED_FLAG_VALUE', value: flag }) } };
        }
    }

    const isCurrentScreening = Number(parsedUserData.screening_version) >= SCREENING_VERSION;
    if (isCurrentScreening && userData.red_flags.length === 0) return missingAnswer('MISSING_RED_FLAGS_ANSWER', 'red_flags');

    const medicalScreeningRaw = parsedUserData.exercise_medical_clearance;
    const hasMedicalAnswers = medicalScreeningRaw !== null && typeof medicalScreeningRaw === 'object' && !Array.isArray(medicalScreeningRaw);
    const blockingCodes = collectBlockingCodes(userData);
    if (blockingCodes.length > 0) return ineligible(blockingCodes, userData);

    if (medicalScreeningRaw === undefined) return missingAnswer('MISSING_MEDICAL_SCREENING_ANSWER', 'exercise_medical_clearance');
    if (!hasMedicalAnswers) {
        return { ok: false, response: { statusCode: 400, body: JSON.stringify({ error: 'INVALID_MEDICAL_SCREENING_PAYLOAD' }) } };
    }

    if (isCurrentScreening) {
        if (!hasPositiveMedicalScreening(userData.exercise_medical_clearance) && userData.exercise_medical_clearance.none !== true) {
            return missingAnswer('MISSING_MEDICAL_SCREENING_ANSWER', 'exercise_medical_clearance');
        }
        if (!userData.age_group) return missingAnswer('MISSING_AGE_GROUP', 'age_group');
        if (userData.health_conditions.length === 0) return missingAnswer('MISSING_HEALTH_CONDITIONS_ANSWER', 'health_conditions');
        if (!hasValidConsent(userData.health_data_consent)) {
            return missingAnswer('MISSING_HEALTH_DATA_CONSENT', 'health_data_consent');
        }
    }

    if (!userData.current_activity_status) {
        return { ok: false, response: { statusCode: 422, body: JSON.stringify({ error: 'MISSING_CURRENT_ACTIVITY_STATUS', field: 'current_activity_status' }) } };
    }
    if (!Array.isArray(CANONICAL.current_activity_status) || !CANONICAL.current_activity_status.includes(userData.current_activity_status)) {
        return { ok: false, response: { statusCode: 400, body: JSON.stringify({ error: 'INVALID_CURRENT_ACTIVITY_STATUS', field: 'current_activity_status' }) } };
    }

    const highIntensityIntent = isHighIntensityIntent(userData);
    const medicalScreeningPositive = hasPositiveMedicalScreening(userData.exercise_medical_clearance);
    const conditionalMedicalScreening = hasConditionalMedicalScreening(userData.exercise_medical_clearance);

    const activityRiskForHighIntensity = isActivityInsufficientForHighIntensity(userData) && medicalScreeningPositive;
    if (highIntensityIntent && (medicalScreeningPositive || activityRiskForHighIntensity)) {
        console.warn(`[PlanGen] status=ineligible_for_plan, reason=medical_screening_high_intensity`);
        return {
            ok: false,
            response: {
                statusCode: 422,
                body: JSON.stringify({
                    error: 'MEDICAL_SCREENING_HIGH_INTENSITY_BLOCK',
                    status: 'ineligible_for_plan',
                    message: 'Nie możemy wygenerować planu o wyższej intensywności bez konsultacji medycznej. Wybierz plan low-intensity lub skonsultuj się z lekarzem.'
                })
            }
        };
    }

    if (conditionalMedicalScreening && !isCautiousOnlyIntent(userData)) {
        console.warn(`[PlanGen] status=ineligible_for_plan, reason=medical_screening_cautious_only`);
        return {
            ok: false,
            response: {
                statusCode: 422,
                body: JSON.stringify({
                    error: 'MEDICAL_SCREENING_CONDITIONAL_REQUIRES_CAUTIOUS_FLOW',
                    status: 'ineligible_for_plan',
                    message: 'Przy dodatnim screeningu warunkowym dostępne są wyłącznie plany low-intensity / rehab / mobility.'
                })
            }
        };
    }

    return { ok: true, userData, parsedUserData, isLegacyScreening: !isCurrentScreening };
}

module.exports = {
    SCREENING_VERSION,
    safeJsonParse,
    hasPositiveMedicalScreening,
    hasHardStopMedicalScreening,
    hasConditionalMedicalScreening,
    isActivityInsufficientForHighIntensity,
    isHighIntensityIntent,
    isCautiousOnlyIntent,
    validateGeneratePlanRequest
};
