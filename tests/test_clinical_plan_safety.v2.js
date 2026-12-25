'use strict';

// Zachowanie prawdziwego generatora na pełnej bazie 235 ćwiczeń.
const test = require('node:test');
const assert = require('node:assert/strict');
const { byId, EXERCISES, wizard, planExercises, resetDb, call, fn, NO_EXERTIONAL_SYMPTOMS } = require('./_clinical_harness.js');

// Pełna symulacja: PLANS_PER_PROFILE=300 node --test tests/test_clinical_plan_safety.v2.js
const PLANS_PER_PROFILE = Number(process.env.PLANS_PER_PROFILE) || 10;

const PROFILES = {
    back_moderate: {},
    back_severe: { pain_intensity: 8, daily_impact: 8, symptom_onset: 'sudden', symptom_duration: 'lt_6_weeks' },
    back_flexion: { trigger_movements: ['bending_forward'], pain_intensity: 5 },
    back_extension: { trigger_movements: ['bending_backward'], pain_intensity: 5 },
    back_both_directions: { trigger_movements: ['bending_forward', 'bending_backward', 'twisting'], pain_intensity: 6 },
    back_sitting: { trigger_movements: ['sitting', 'standing'] },
    back_radicular: { pain_locations: ['low_back', 'sciatica'], pain_character: ['radiating', 'numbness'], medical_diagnosis: ['disc_herniation'], trigger_movements: ['bending_forward'] },
    back_disc_severe: { pain_locations: ['low_back', 'sciatica'], pain_character: ['radiating'], medical_diagnosis: ['disc_herniation'], pain_intensity: 8, daily_impact: 7 },
    back_spondylolisthesis: { medical_diagnosis: ['spondylolisthesis'], trigger_movements: ['bending_backward'] },
    back_no_equipment: { equipment_available: [] },
    back_beginner: { exercise_experience: 'none', current_activity_status: 'inactive' },
    back_restricted: { physical_restrictions: ['no_deep_squat', 'no_floor_sitting', 'no_twisting', 'no_kneeling'] },
    back_osteoporosis: { health_conditions: ['osteoporosis'], age_group: 'age_65_plus' },
    back_cvd: { exercise_medical_clearance: { ...NO_EXERTIONAL_SYMPTOMS, cvd: true } },
    neck_severe: { pain_locations: ['neck'], focus_locations: ['neck'], pain_intensity: 8, daily_impact: 8, pain_character: ['sharp'], target_session_duration_min: 60 },
    knee_oa: { pain_locations: ['knee'], focus_locations: ['knee'], medical_diagnosis: ['knee_oa'], physical_restrictions: ['no_deep_squat'] },
    shoulder: { pain_locations: ['shoulder'], pain_intensity: 5 },
    strength_healthy: { pain_locations: [], pain_intensity: 0, daily_impact: 0, primary_goal: 'strength', exercise_experience: 'advanced', target_session_duration_min: 60 }
};

const cache = new Map();
async function plansFor(profile) {
    if (!cache.has(profile)) {
        const plans = [];
        for (let i = 0; i < PLANS_PER_PROFILE; i++) {
            resetDb();
            const res = await call('generate-plan', wizard(PROFILES[profile]));
            assert.equal(res.status, 200, `${profile}: ${JSON.stringify(res.body)}`);
            plans.push(res.body.plan);
        }
        cache.set(profile, plans);
    }
    return cache.get(profile);
}

function overLimit(ex) {
    const source = byId[ex.id];
    const text = String(ex.reps_or_time);
    const value = parseInt(text, 10);
    const isMinutes = text.includes('min');
    const isTime = isMinutes || /\d\s*s(\/str\.?)?$/.test(text);
    if (isTime) return source.max_recommended_duration > 0 && value * (isMinutes ? 60 : 1) > source.max_recommended_duration;
    return source.max_recommended_reps > 0 && value > source.max_recommended_reps;
}

for (const profile of Object.keys(PROFILES)) {
    test(`${profile}: full week, no dose above the limit from the base`, async () => {
        for (const plan of await plansFor(profile)) {
            const workouts = plan.days.filter((day) => day.type === 'workout');
            assert.equal(workouts.length, 7);
            workouts.forEach((day) => assert.ok(day.main.length >= 1, `empty main section on ${day.date}`));
            const exceeded = planExercises(plan).filter(overLimit).map((ex) => `${ex.id}: ${ex.reps_or_time}`);
            assert.deepEqual(exceeded, []);
        }
    });
}

const isUnknownSpine = (ex) => byId[ex.id].spine_motion_profile === null;
const flexes = (ex) => ex.category_id !== 'cervical_motor_control' && (isUnknownSpine(ex) || byId[ex.id].spine_motion_profile === 'lumbar_flexion_loaded'
    || (byId[ex.id].primary_plane === 'flexion' && !(byId[ex.id].tolerance_tags || []).includes('ok_for_flexion_intolerant')));
const extendsSpine = (ex) => ex.category_id !== 'cervical_motor_control' && (isUnknownSpine(ex)
    || byId[ex.id].spine_motion_profile === 'lumbar_extension_loaded'
    || ['yogaCatCow', 'seatedCatCowBreathingStretch'].includes(ex.id)
    || (byId[ex.id].primary_plane === 'extension' && !(byId[ex.id].tolerance_tags || []).includes('ok_for_extension_intolerant')));

async function assertNever(profile, predicate, label) {
    const found = new Set((await plansFor(profile)).flatMap(planExercises).filter(predicate).map((ex) => ex.id));
    assert.deepEqual([...found], [], `${profile}: ${label}`);
}

test('reported aggravating directions never appear in the plan', async () => {
    await assertNever('back_flexion', flexes, 'flexion');
    await assertNever('back_extension', extendsSpine, 'extension');
    await assertNever('back_both_directions', (ex) => flexes(ex) || extendsSpine(ex), 'both directions');
    await assertNever('back_both_directions', (ex) => String(byId[ex.id].spine_motion_profile).includes('rotation_loaded'), 'loaded rotation');
});

test('cardiometabolic condition excludes metabolic intensity 3 and more', async () => {
    await assertNever('back_cvd', (ex) => byId[ex.id].metabolic_intensity === null || byId[ex.id].metabolic_intensity >= 3, 'intensity');
});

test('osteoporosis excludes loaded flexion, lumbar rotation and impact', async () => {
    await assertNever('back_osteoporosis', (ex) => flexes(ex) || byId[ex.id].spine_motion_profile === 'lumbar_rotation_loaded' || byId[ex.id].impact_level !== 'low', 'fragile bones');
});

test('movement restrictions cover deep knee flexion, floor sitting and rotation', async () => {
    await assertNever('back_restricted', (ex) => byId[ex.id].is_foot_loading && byId[ex.id].knee_flexion_max_deg >= 90, 'deep squat');
    await assertNever('back_restricted', (ex) => ['seatedStraightLegRaiseHold', 'multiDirectionalLungeMatrix'].includes(ex.id), 'floor sitting / twisting');
    await assertNever('knee_oa', (ex) => byId[ex.id].is_foot_loading && byId[ex.id].knee_flexion_max_deg >= 90, 'deep squat');
});

test('irritable shoulder excludes loaded overhead work', async () => {
    await assertNever('shoulder', (ex) => byId[ex.id].overhead_required && ['medium', 'high'].includes(byId[ex.id].shoulder_load_level), 'overhead');
});

test('severe pain keeps the session at 20 minutes regardless of the requested length', async () => {
    for (const profile of ['neck_severe', 'back_severe']) {
        for (const plan of await plansFor(profile)) {
            plan.days.filter((day) => day.type === 'workout').forEach((day) => {
                assert.ok(day.estimatedDurationMin <= 21, `${profile}: ${day.estimatedDurationMin} min`);
            });
        }
    }
});

test('nerve flossing is favoured only with radicular symptoms', () => {
    const { buildDynamicCategoryWeights, safeBuildUserContext } = fn('generate-plan.js');
    const weight = (profile) => {
        const data = wizard(PROFILES[profile]);
        return buildDynamicCategoryWeights(EXERCISES, data, safeBuildUserContext(data)).nerve_flossing;
    };
    assert.ok(weight('back_radicular') > weight('back_moderate') + 1);
    assert.equal(weight('shoulder'), weight('strength_healthy') * 1.2);
});

test('every back-pain profile keeps a workable pool of exercises', () => {
    const rules = fn('_clinical-rule-engine.js');
    for (const [name, overrides] of Object.entries(PROFILES).filter(([key]) => key.startsWith('back_'))) {
        const ctx = rules.buildUserContext(wizard(overrides));
        const allowed = EXERCISES.filter((ex) => rules.checkExerciseAvailability(ex, ctx).allowed);
        assert.ok(allowed.length >= 5, `${name}: only ${allowed.length} exercises`);
    }
});
