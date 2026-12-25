// ExerciseApp/netlify/functions/_clinical-rule-engine.js

const { derivePainZoneSet, normalizeDiagnosisArray } = require('./_pain-taxonomy.js');
const { normalizeWizardPayload } = require('./_wizard-canonical.js');
const { createClinicalRules, findSafetyDataGaps, KNOWN_POSITIONS, isRotationalPlane } = require('../../shared/clinical-core/index.js');

function isExerciseSafeForFatigue(ex, strictLevel = 0) {
    const impact = (ex.impact_level || 'low').toLowerCase();
    const spineLoad = (ex.spine_load_level || 'low').toLowerCase();
    const kneeLoad = (ex.knee_load_level || 'low').toLowerCase();
    const diff = ex.difficulty_level || 1;
    const met = ex.metabolic_intensity || 1;
    const style = ex.conditioning_style || 'none';

    if (strictLevel === 0) {
        if (impact === 'high' || spineLoad === 'high' || kneeLoad === 'high' || diff >= 4 || met >= 4 || style === 'interval') return false;
    } else if (strictLevel === 1) {
        if (impact === 'high' || spineLoad === 'high' || kneeLoad === 'high' || diff >= 5 || met >= 4 || style === 'interval') return false;
    } else if (strictLevel === 2) {
        if (impact === 'high' || spineLoad === 'high' || kneeLoad === 'high' || diff >= 5 || met >= 5 || style === 'interval') return false;
    }
    return true;
}

const sharedClinicalRules = createClinicalRules({
    normalizeWizardData: normalizeWizardPayload,
    derivePainZoneSet,
    normalizeDiagnosisArray
});

module.exports = {
    buildUserContext: sharedClinicalRules.buildClinicalContext,
    checkExerciseAvailability: sharedClinicalRules.checkExerciseAvailability,
    checkEquipment: sharedClinicalRules.checkEquipment,
    violatesDiagnosis: sharedClinicalRules.violatesDiagnosis,
    getKneeRomPolicy: sharedClinicalRules.getKneeRomPolicy,
    detectTolerancePattern: sharedClinicalRules.detectTolerancePattern,
    passesTolerancePattern: sharedClinicalRules.passesTolerancePattern,
    findSafetyDataGaps,
    KNOWN_POSITIONS,
    isRotationalPlane,
    isExerciseSafeForFatigue
};
