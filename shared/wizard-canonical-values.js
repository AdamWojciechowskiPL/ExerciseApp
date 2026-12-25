// Musi być zgodny z wizard-canonical-values.json (pilnuje tego test).
const CANONICAL_VALUES = {
    pain_locations: ['neck', 'cervical', 'thoracic', 'low_back', 'lumbar_general', 'lumbar', 'si_joint', 'hip', 'sciatica', 'knee', 'ankle', 'shoulder', 'calf', 'thigh'],
    focus_locations: ['neck', 'thoracic', 'low_back', 'lumbar', 'lumbar_general', 'si_joint', 'hip', 'knee', 'core', 'glute', 'full_body', 'metabolic', 'sleep', 'office'],
    medical_diagnosis: ['scoliosis', 'disc_herniation', 'stenosis', 'facet_syndrome', 'piriformis', 'spondylolisthesis', 'chondromalacia', 'meniscus_tear', 'acl_rehab', 'mcl_rehab', 'lcl_rehab', 'knee_oa', 'jumpers_knee', 'other', 'none'],
    red_flags: ['trauma_major_recent', 'minor_trauma_high_fragility', 'cauda_equina_symptoms', 'progressive_neuro_deficit', 'oncologic_history_or_cancer_suspicion', 'infection_risk_significant', 'fracture_risk_osteoporosis_steroids', 'night_rest_pain_unrelenting', 'neck_vascular_symptoms', 'calf_dvt_suspected', 'new_pain_after_cancer', 'hot_swollen_joint', 'knee_unable_to_bear_weight', 'myelopathy_symptoms', 'unexplained_weight_loss', 'knee_locking_giving_way', 'none'],
    physical_restrictions: ['foot_injury', 'no_kneeling', 'no_deep_squat', 'no_floor_sitting', 'no_twisting', 'no_high_impact', 'none'],
    hobby: ['cycling', 'running', 'swimming', 'gym', 'yoga', 'walking', 'none'],
    focus: ['mobility', 'stability', 'strength', 'conditioning', 'breathing'],
    symptom_onset: ['sudden', 'post_traumatic', 'gradual'],
    symptom_duration: ['lt_6_weeks', 'w6_12_weeks', 'gt_12_weeks'],
    symptom_trend: ['improving', 'stable', 'worsening'],
    current_activity_status: ['inactive', 'light_regular', 'regular_moderate', 'regular_vigorous'],
    exercise_medical_clearance_fields: ['cvd', 'metabolic', 'renal', 'chest_pain_exertional', 'syncope_exertional', 'dyspnea_disproportionate', 'recent_cardiac_event', 'uncontrolled_hypertension'],
    age_group: ['under_18', 'age_18_39', 'age_40_64', 'age_65_plus'],
    health_conditions: ['pregnancy_postpartum', 'recent_surgery_12w', 'anticoagulants', 'steroids_longterm', 'osteoporosis', 'cancer_history', 'none'],
    equipment: {
        ignorable: ['none', 'brak', '', 'brak sprzętu', 'masa własna', 'bodyweight'],
        aliases: { mata: 'exercise mat', mat: 'exercise mat' }
    }
};

export default CANONICAL_VALUES;
