'use strict';

const {
    inferMissingSessionData,
    updatePreferences,
    analyzeAndAdjustPlan
} = require('../_amps-engine.js');

function enrichSessionLog(session_data, settings) {
    if (session_data.sessionLog) {
        session_data.sessionLog = inferMissingSessionData(session_data.sessionLog, settings);
    }
    return session_data;
}

async function applyPreferenceAndPlanAdaptation(client, userId, sessionLog, exerciseRatings, exerciseDifficultyRatings, progressContext) {
    if ((exerciseRatings && exerciseRatings.length > 0) || (exerciseDifficultyRatings && exerciseDifficultyRatings.length > 0)) {
        await updatePreferences(client, userId, exerciseRatings, exerciseDifficultyRatings);
    }

    return analyzeAndAdjustPlan(client, userId, sessionLog, progressContext);
}

module.exports = { enrichSessionLog, applyPreferenceAndPlanAdaptation };
