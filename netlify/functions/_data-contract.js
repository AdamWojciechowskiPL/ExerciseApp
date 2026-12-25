// netlify/functions/_data-contract.js
'use strict';

const PAIN_MONITORING_VERSION = 1;
const MAX_NOTE_LENGTH = 200;
const NEXT_DAY_RESPONSES = ['better', 'same', 'worse'];
const NEXT_DAY_FLAGS = ['stiffness_increased', 'swelling', 'night_pain', 'neuro_red_flags'];

const isNprs = (value) => typeof value === 'number' && value >= 0 && value <= 10;
const invalid = (error) => ({ valid: false, error });

/**
 * Waliduje feedback ze schematu pain_monitoring. Odrzuca każde odstępstwo.
 */
function validatePainMonitoring(feedback, { requireAfter24h = false } = {}) {
    if (!feedback || typeof feedback !== 'object') return invalid('Missing feedback');
    if (feedback.type !== 'pain_monitoring') return invalid('Unsupported feedback type');
    if (feedback.schema_version !== PAIN_MONITORING_VERSION) return invalid('Unsupported schema version');

    if (!isNprs(feedback.during?.max_nprs)) return invalid('Invalid during.max_nprs (0-10)');
    if (feedback.baseline_nprs !== undefined && !isNprs(feedback.baseline_nprs)) return invalid('Invalid baseline_nprs (0-10)');

    const after = feedback.after24h;
    if (requireAfter24h && !after) return invalid('Missing "after24h" section');
    if (after) {
        if (!isNprs(after.max_nprs)) return invalid('Invalid after24h.max_nprs (0-10)');
        if (typeof after.delta_vs_baseline !== 'number' || Math.abs(after.delta_vs_baseline) > 10) return invalid('Invalid after24h.delta_vs_baseline (-10 to 10)');
        if (!NEXT_DAY_RESPONSES.includes(after.response)) return invalid('Invalid after24h.response');
        for (const field of NEXT_DAY_FLAGS) {
            if (typeof after[field] !== 'boolean') return invalid(`Missing required boolean field: ${field}`);
        }
    }

    if (feedback.note !== undefined && (typeof feedback.note !== 'string' || feedback.note.length > MAX_NOTE_LENGTH)) {
        return invalid(`Invalid note (max ${MAX_NOTE_LENGTH} chars)`);
    }
    return { valid: true };
}

module.exports = { validatePainMonitoring, PAIN_MONITORING_VERSION, NEXT_DAY_RESPONSES, NEXT_DAY_FLAGS };
