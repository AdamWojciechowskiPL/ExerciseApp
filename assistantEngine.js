// ExerciseApp/assistantEngine.js
// assistantEngine.js

import { state } from './state.js';

/**
 * MÓZG SYSTEMU (ASSISTANT ENGINE) v4.3 (AMPS S.A.F.E. Update)
 */

export const assistant = {

    // AMPS PHASE 3: CLASSIFICATION (S.A.F.E. Compatible)
    classifySessionPerformance: (sessionLog) => {
        const groups = {
            good: [],
            moderate: [],
            difficult: []
        };

        const uniqueLogs = new Map();
        // Deduplicate logs (take last status)
        sessionLog.forEach(log => {
            if (log.isRest || log.status === 'skipped') return;
            uniqueLogs.set(log.exerciseId || log.id, log);
        });

        uniqueLogs.forEach(log => {
            const rating = log.rating || 'none';
            const tech = log.tech !== undefined && log.tech !== null ? log.tech : -1;
            const rir = log.rir !== undefined && log.rir !== null ? log.rir : -1;

            let classification = 'moderate';

            // Rules - updated for S.A.F.E values
            // S.A.F.E Struggle (Red) -> RIR 0
            if (log.status === 'stopped_pain' || rating === 'hard' || (tech !== -1 && tech <= 4) || rir === 0) {
                classification = 'difficult';
            }
            // S.A.F.E Solid/Easy (Blue/Green) -> RIR >= 2
            else if (rating === 'good' || (tech >= 8 && rir >= 2)) {
                classification = 'good';
            }

            groups[classification].push(log);
        });

        return groups;
    }
};