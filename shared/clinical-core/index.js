// ExerciseApp/shared/clinical-core/index.js

const ClinicalRulesCore = (() => {
    const contracts = typeof globalThis !== 'undefined' && globalThis.__ClinicalContracts
        ? globalThis.__ClinicalContracts
        : (typeof require === 'function' ? require('./contracts.js') : null);

    const { DECISION_REASONS } = contracts;

    const DIFFICULTY_MAP = { none: 1, occasional: 2, regular: 3, advanced: 4 };

    const KNOWN_POSITIONS = [
        'standing', 'sitting', 'kneeling', 'half_kneeling', 'quadruped', 'supine', 'prone', 'side_lying'
    ];

    const norm = (v) => String(v || '').trim().toLowerCase();
    const getField = (ex, snake, camel, fallback = '') => ex?.[snake] ?? ex?.[camel] ?? fallback;

    const isRotationalPlane = (p) => {
        const plane = norm(p);
        return plane === 'rotation' || plane === 'transverse';
    };

    const SEVERE_PAIN_NPRS = 8;
    const SHOULDER_OVERHEAD_LIMIT_NPRS = 4;
    const DEEP_KNEE_FLEXION_DEG = 90;
    const GREEN_SESSIONS_TO_RELAX_DIRECTION = 3;

    // Baza ma jedno pole na profil ruchu, a te ćwiczenia łączą dwa kierunki.
    const ROTATIONAL_EXERCISE_IDS = new Set(['multiDirectionalLungeMatrix', 'sphinxPoseGentleRotation']);
    const EXTENSION_EXERCISE_IDS = new Set(['yogaCatCow', 'seatedCatCowBreathingStretch']);
    const SPINE_PROFILES = new Set([
        'neutral', 'lumbar_flexion_loaded', 'lumbar_extension_loaded',
        'lumbar_rotation_loaded', 'lumbar_lateral_flexion_loaded', 'thoracic_rotation_loaded'
    ]);
    const SEAT_EQUIPMENT = ['chair', 'bench', 'bed', 'desk', 'krzesło', 'ławka', 'łóżko', 'biurko'];
    const IGNORABLE_EQUIPMENT = new Set(['none', 'brak', '', 'brak sprzętu', 'masa własna', 'bodyweight']);
    const EQUIPMENT_ALIASES = { mata: 'exercise mat', mat: 'exercise mat' };
    const canonicalEquipment = (item) => EQUIPMENT_ALIASES[norm(item)] || norm(item);
    const SEAT_OPTIONAL_CATEGORIES = new Set(['cervical_motor_control', 'breathing', 'ankle_mobility']);
    const CARDIOMETABOLIC_FIELDS = ['cvd', 'metabolic', 'renal'];
    const MAX_METABOLIC_INTENSITY_WITH_CONDITION = 2;

    const HIGH_KNEE_LOAD_DIAGNOSES = new Set(['chondromalacia', 'meniscus_tear', 'acl_rehab', 'mcl_rehab', 'lcl_rehab', 'knee_oa']);
    const HIGH_SPINE_LOAD_DIAGNOSES = new Set(['disc_herniation', 'spondylolisthesis']);
    const EARLY_REHAB_KNEE_DIAGNOSES = new Set(['acl_rehab', 'mcl_rehab', 'lcl_rehab']);
    const KNEE_FLEXION_LIMITS = {
        footLoaded: { severe: 45, moderate: 60, soft: 110 },
        unloaded: { severe: 90, moderate: 90, soft: 120 }
    };
    const SEVERE_PAIN_LEVEL3_CATEGORIES = new Set([
        'core_anti_extension', 'core_anti_rotation', 'core_stability', 'glute_activation', 'scapular_stability',
        'nerve_flossing', 'breathing', 'hip_mobility', 'spine_mobility'
    ]);

    // Puste pole w bazie znaczy „nie wiadomo”, a nie „bezpieczne”. Pole nieobecne (undefined) nie jest luką.
    const findSafetyDataGaps = (row) => {
        const spine = row?.spine_motion_profile !== undefined ? row.spine_motion_profile : row?.spineMotionProfile;
        const gaps = [];
        if (spine !== undefined && !SPINE_PROFILES.has(norm(spine))) gaps.push('spine');
        if (row?.metabolic_intensity === null) gaps.push('metabolic');
        if (row?.overhead_required === null) gaps.push('overhead');
        return gaps;
    };

    // Jeden odczyt pól dla zapisu z bazy (snake_case), z biblioteki przeglądarki i z silnika planu.
    const readExercise = (ex) => {
        const kneeLoadRaw = getField(ex, 'knee_load_level', 'kneeLoadLevel', null);
        const degRaw = getField(ex, 'knee_flexion_max_deg', 'kneeFlexionMaxDeg', null);
        const deg = degRaw === null || degRaw === '' ? NaN : Number(degRaw);
        const isFootLoading = getField(ex, 'is_foot_loading', 'isFootLoading', false) === true;
        const kneeFlexionDeg = Number.isFinite(deg) && deg >= 0 && deg <= 150 ? deg : null;
        const tags = getField(ex, 'tolerance_tags', 'toleranceTags', []);
        const zones = getField(ex, 'pain_relief_zones', 'painReliefZones', []);
        const equipment = ex?.equipment;
        const gaps = Array.isArray(ex?.safetyDataGaps) ? ex.safetyDataGaps : findSafetyDataGaps(ex);
        return {
            id: ex?.id,
            gaps,
            category: norm(ex?.category_id ?? ex?.categoryId ?? ex?.categoryid),
            plane: norm(getField(ex, 'primary_plane', 'primaryPlane', 'multi')) || 'multi',
            position: norm(ex?.position),
            spineProfile: norm(getField(ex, 'spine_motion_profile', 'spineMotionProfile', 'neutral')) || 'neutral',
            spineLoad: norm(getField(ex, 'spine_load_level', 'spineLoadLevel', 'low')) || 'low',
            kneeLoad: norm(kneeLoadRaw) || 'low',
            shoulderLoad: norm(getField(ex, 'shoulder_load_level', 'shoulderLoadLevel', 'low')) || 'low',
            impact: norm(getField(ex, 'impact_level', 'impactLevel', 'low')) || 'low',
            difficulty: Number(getField(ex, 'difficulty_level', 'difficultyLevel', 1)) || 1,
            metabolic: Number(getField(ex, 'metabolic_intensity', 'metabolicIntensity', 1)) || 1,
            overhead: gaps.includes('overhead') || getField(ex, 'overhead_required', 'overheadRequired', false) === true,
            tempo: norm(getField(ex, 'default_tempo', 'defaultTempo', '')),
            tags: Array.isArray(tags) ? tags.map(norm) : [],
            zones: Array.isArray(zones) ? zones.map(norm) : [],
            equipment: (Array.isArray(equipment) ? equipment : String(equipment || '').split(',')).map(norm).filter(Boolean),
            isFootLoading,
            kneeFlexionDeg,
            kneeFlexionApplies: typeof ex?.kneeFlexionApplicability === 'boolean'
                ? ex.kneeFlexionApplicability
                : kneeFlexionDeg !== null || isFootLoading || (kneeLoadRaw !== null && !['', 'none'].includes(norm(kneeLoadRaw)))
        };
    };

    const computeAcuteGuard = (data) => {
        const isAcute = data.symptom_onset === 'sudden' || data.symptom_onset === 'post_traumatic' || data.symptom_duration === 'lt_6_weeks';
        const isWorsening = data.symptom_trend === 'worsening';
        return { isAcute, isWorsening, isAcuteWorsening: isAcute && isWorsening };
    };

    // Kierunek zgłoszony jako nasilający jest blokowany od pierwszego dnia; sama ulga jest wskazówką.
    const resolveDirections = (triggers, reliefs, { greenStreak = 0, confirmedWorse = false } = {}) => {
        const safeTriggers = Array.isArray(triggers) ? triggers : [];
        const safeReliefs = Array.isArray(reliefs) ? reliefs : [];
        const reported = [];
        const hinted = [];
        if (safeTriggers.includes('bending_forward')) reported.push('flexion');
        if (safeTriggers.includes('bending_backward')) reported.push('extension');
        if (safeTriggers.includes('twisting')) reported.push('rotation');
        if (safeReliefs.includes('bending_backward') && !reported.includes('flexion')) hinted.push('flexion');
        if (safeReliefs.includes('bending_forward') && !reported.includes('extension')) hinted.push('extension');

        // Dwa kolejne pogorszenia po treningu potwierdzają także sam „łagodny” sygnał.
        if (confirmedWorse) return { blocked: reported.length > 0 ? reported : hinted, biased: reported.length > 0 ? hinted : [] };
        if (greenStreak >= GREEN_SESSIONS_TO_RELAX_DIRECTION) return { blocked: [], biased: [...reported, ...hinted] };
        return { blocked: reported, biased: hinted };
    };

    const getToleranceBias = (tolerancePattern, directions, confirmed) => {
        const direction = { flexion_intolerant: 'flexion', extension_intolerant: 'extension' }[tolerancePattern];
        const strength = !direction ? 0 : (directions.blocked.includes(direction) ? 1 : 0.35);
        return { pattern: tolerancePattern, strength, confirmed };
    };

    const detectTolerancePattern = (triggers, reliefs) => {
        const safeTriggers = Array.isArray(triggers) ? triggers : [];
        const safeReliefs = Array.isArray(reliefs) ? reliefs : [];

        if (safeTriggers.includes('bending_forward')) return 'flexion_intolerant';
        if (safeTriggers.includes('bending_backward')) return 'extension_intolerant';
        if (safeReliefs.includes('bending_backward')) return 'flexion_intolerant';
        if (safeReliefs.includes('bending_forward')) return 'extension_intolerant';
        return 'neutral';
    };

    const hasRotationProfile = (e) => e.gaps.includes('spine') || e.spineProfile.includes('rotation_loaded') || ROTATIONAL_EXERCISE_IDS.has(e.id);

    // Pytanie o ruch nasilający dotyczy tułowia, dlatego ćwiczenia kontroli szyi są poza tą regułą.
    const loadsDirection = (e, direction) => {
        if (e.category === 'cervical_motor_control') return false;
        if (e.gaps.includes('spine')) return true;
        if (direction === 'flexion') {
            return e.spineProfile === 'lumbar_flexion_loaded' || (e.plane === 'flexion' && !e.tags.includes('ok_for_flexion_intolerant'));
        }
        if (direction === 'extension') {
            return e.spineProfile === 'lumbar_extension_loaded' || EXTENSION_EXERCISE_IDS.has(e.id) || (e.plane === 'extension' && !e.tags.includes('ok_for_extension_intolerant'));
        }
        if (direction === 'rotation') return hasRotationProfile(e);
        return false;
    };

    const passesTolerancePattern = (ex, tolerancePattern) => {
        const direction = { flexion_intolerant: 'flexion', extension_intolerant: 'extension' }[tolerancePattern];
        return !direction || !loadsDirection(readExercise(ex), direction);
    };

    const createClinicalRules = (deps = {}) => {
        const normalizeWizardData = typeof deps.normalizeWizardData === 'function' ? deps.normalizeWizardData : ((data) => data || {});
        const derivePainZoneSet = typeof deps.derivePainZoneSet === 'function'
            ? deps.derivePainZoneSet
            : ((painLocations = []) => new Set(Array.isArray(painLocations) ? painLocations.map(norm).filter(Boolean) : []));
        const normalizeDiagnosisArray = typeof deps.normalizeDiagnosisArray === 'function'
            ? deps.normalizeDiagnosisArray
            : ((raw = []) => Array.isArray(raw) ? raw.map(norm).filter(Boolean) : []);

        // status: ocena ostatnich sesji (painStatus, greenStreak, directionalNegative24hCount), liczona przez serwer.
        const buildClinicalContext = (wizardData, status = {}) => {
            if (!wizardData) return null;
            const data = normalizeWizardData(wizardData || {});
            const tolerancePattern = detectTolerancePattern(data.trigger_movements, data.relief_movements);
            const directionalNegative24hCount = Math.max(0, parseInt(status?.directionalNegative24hCount ?? data.directional_negative_24h_count, 10) || 0);
            const confirmedDirectionalIntolerance = directionalNegative24hCount >= 2;
            const directions = resolveDirections(data.trigger_movements, data.relief_movements, {
                greenStreak: Number(status?.greenStreak) || 0,
                confirmedWorse: confirmedDirectionalIntolerance
            });
            const painIntensity = parseInt(data.pain_intensity, 10) || 0;
            const painChar = data.pain_character || [];
            const isPainSharp = painChar.includes('sharp') || painChar.includes('burning') || painChar.includes('radiating');

            let severityScore = (painIntensity + (parseInt(data.daily_impact, 10) || 0)) / 2;
            if (isPainSharp) severityScore *= 1.2;
            if (painIntensity >= SEVERE_PAIN_NPRS) severityScore = Math.max(severityScore, painIntensity);
            const isSevere = severityScore >= 6.5;

            let difficultyCap = DIFFICULTY_MAP[data.exercise_experience] || 2;
            if (isSevere) difficultyCap = Math.min(difficultyCap, 2);
            else if (isPainSharp && severityScore >= 4) difficultyCap = Math.min(difficultyCap, 3);

            const acuteGuard = computeAcuteGuard(data);
            if (acuteGuard.isAcuteWorsening) {
                difficultyCap = Math.min(difficultyCap, 2);
                severityScore = Math.max(severityScore, 6);
            }

            const conditions = Array.isArray(data.health_conditions) ? data.health_conditions.map(norm) : [];
            const clearance = data.exercise_medical_clearance || {};
            if (conditions.includes('recent_surgery_12w')) difficultyCap = Math.min(difficultyCap, 2);

            const painLocs = Array.isArray(data.pain_locations) ? data.pain_locations : [];
            const painFilters = new Set();
            if (painLocs.length > 0) {
                painLocs.forEach((loc) => painFilters.add(loc));
                if (painLocs.includes('si_joint') || painLocs.includes('hip')) painFilters.add('low_back');
                if (painLocs.includes('low_back') || painLocs.includes('lumbar') || painLocs.includes('lumbar_general')) {
                    painFilters.add('low_back');
                    painFilters.add('lumbar_general');
                }
                if (painLocs.includes('knee')) painFilters.add('knee');
            } else {
                painFilters.add('low_back');
                painFilters.add('lumbar_general');
                painFilters.add('thoracic');
            }

            return {
                tolerancePattern,
                toleranceBias: getToleranceBias(tolerancePattern, directions, confirmedDirectionalIntolerance),
                directions,
                acuteGuard,
                isSevere,
                severityScore,
                painIntensity,
                painStatus: status?.painStatus || null,
                difficultyCap,
                hasCardiometabolicCondition: CARDIOMETABOLIC_FIELDS.some((field) => clearance[field] === true),
                healthConditions: conditions,
                painFilters,
                painZoneSet: derivePainZoneSet(painLocs),
                userEquipment: new Set((data.equipment_available || []).map(norm).filter(Boolean)),
                physicalRestrictions: data.physical_restrictions || [],
                medicalDiagnosis: normalizeDiagnosisArray(data.medical_diagnosis),
                blockedIds: new Set(),
                symptomProfile: {
                    onset: data.symptom_onset || '',
                    duration: data.symptom_duration || '',
                    trend: data.symptom_trend || ''
                },
                directionalNegative24hCount,
                confirmedDirectionalIntolerance
            };
        };

        const checkEquipment = (ex, userEquipmentSet) => {
            if (!userEquipmentSet) return true;
            const owned = new Set([...userEquipmentSet].map(canonicalEquipment));
            return readExercise(ex).equipment
                .map(canonicalEquipment)
                .filter((item) => !IGNORABLE_EQUIPMENT.has(item))
                .every((item) => owned.has(item));
        };

        const hasPainIn = (ctx, zones) => zones.some((zone) => ctx.painFilters?.has(zone));

        const violatesRestrictions = (ex, ctx) => {
            const e = readExercise(ex);
            const restrictions = ctx.physicalRestrictions || [];

            if (restrictions.includes('no_kneeling') && ['kneeling', 'quadruped', 'half_kneeling'].includes(e.position)) return true;
            if (restrictions.includes('no_twisting') && (isRotationalPlane(e.plane) || hasRotationProfile(e))) return true;
            if (restrictions.includes('no_floor_sitting') && e.position === 'sitting'
                && !e.equipment.some((item) => SEAT_EQUIPMENT.includes(item))
                && !SEAT_OPTIONAL_CATEGORIES.has(e.category)) return true;
            if (restrictions.includes('no_high_impact') && e.impact === 'high') return true;

            if (restrictions.includes('foot_injury')) {
                if (e.isFootLoading) return true;
                if (e.impact === 'medium' || e.impact === 'high') return true;
                if (['standing', 'lunge', 'squat', 'half_kneeling'].includes(e.position)) return true;
            }

            if (hasPainIn(ctx, ['knee', 'knee_anterior']) && e.kneeLoad === 'high') return true;
            if (restrictions.includes('no_deep_squat')) {
                if (e.kneeLoad === 'high') return true;
                if (e.isFootLoading && e.kneeFlexionDeg !== null && e.kneeFlexionDeg >= DEEP_KNEE_FLEXION_DEG) return true;
            }

            if (e.overhead) {
                const isShoulderIrritable = hasPainIn(ctx, ['shoulder']) && ctx.painIntensity >= SHOULDER_OVERHEAD_LIMIT_NPRS;
                if (isShoulderIrritable && e.shoulderLoad !== 'low') return true;

                if (ctx.isSevere && hasPainIn(ctx, ['cervical', 'neck', 'shoulder'])) {
                    const isGentleScapular = ['scapular_stability', 'scapularstability'].includes(e.category)
                        && e.shoulderLoad === 'low' && e.difficulty <= 2 && ['sagittal', 'multi'].includes(e.plane);
                    return !isGentleScapular;
                }
            }

            return false;
        };

        const getKneeRomPolicy = (ex, ctx) => {
            const e = readExercise(ex);
            const diagnosis = ctx.medicalDiagnosis || [];
            const isKneeRelevant = diagnosis.some((d) => HIGH_KNEE_LOAD_DIAGNOSES.has(d)) || hasPainIn(ctx, ['knee', 'knee_anterior', 'patella']);
            if (!isKneeRelevant || !e.kneeFlexionApplies) return { applies: false, blocked: false, capMode: null, softPenalty: 1.0 };

            const limits = e.isFootLoading ? KNEE_FLEXION_LIMITS.footLoaded : KNEE_FLEXION_LIMITS.unloaded;
            const safetyLimit = ctx.isSevere ? limits.severe : limits.moderate;
            const hasRecentFlare = Number(ctx.directionalNegative24hCount || 0) >= 2 || norm(ctx.painStatus) === 'red';
            const isHard = ctx.isSevere || hasRecentFlare || diagnosis.some((d) => EARLY_REHAB_KNEE_DIAGNOSES.has(d));

            if (isHard) {
                return { applies: true, blocked: e.kneeFlexionDeg === null || e.kneeFlexionDeg > safetyLimit, capMode: 'hard', softPenalty: 1.0 };
            }
            if (e.kneeFlexionDeg === null) return { applies: true, blocked: false, capMode: 'soft', softPenalty: 0.85 };
            return {
                applies: true,
                blocked: e.kneeFlexionDeg > limits.soft,
                capMode: 'soft',
                softPenalty: e.kneeFlexionDeg > safetyLimit ? 0.7 : 1.0
            };
        };

        const violatesDiagnosis = (ex, ctx) => {
            const e = readExercise(ex);
            const diagnosis = ctx.medicalDiagnosis || [];
            if (e.kneeLoad === 'high' && diagnosis.some((d) => HIGH_KNEE_LOAD_DIAGNOSES.has(d))) return true;
            if (e.spineLoad === 'high' && diagnosis.some((d) => HIGH_SPINE_LOAD_DIAGNOSES.has(d))) return true;
            if (e.impact === 'high' && diagnosis.includes('disc_herniation')) return true;
            return getKneeRomPolicy(ex, ctx).blocked;
        };

        const violatesMedicalPrecaution = (ex, ctx) => {
            const e = readExercise(ex);
            if (ctx.hasCardiometabolicCondition && (e.gaps.includes('metabolic') || e.metabolic > MAX_METABOLIC_INTENSITY_WITH_CONDITION)) return true;

            const conditions = ctx.healthConditions || [];
            const hasFragileBones = conditions.includes('osteoporosis') || conditions.includes('steroids_longterm');
            const isPregnant = conditions.includes('pregnancy_postpartum');
            const isImpact = e.impact === 'medium' || e.impact === 'high';

            if ((hasFragileBones || isPregnant || conditions.includes('anticoagulants') || conditions.includes('recent_surgery_12w')) && isImpact) return true;
            if (hasFragileBones) {
                if (loadsDirection(e, 'flexion')) return true;
                if (['lumbar_rotation_loaded', 'lumbar_lateral_flexion_loaded'].includes(e.spineProfile)) return true;
                if (hasRotationProfile(e) && e.spineLoad !== 'low') return true;
                if (e.spineLoad === 'high') return true;
            }
            if (isPregnant && (['prone', 'supine'].includes(e.position) || loadsDirection(e, 'flexion') || e.spineLoad === 'high')) return true;
            return false;
        };

        const violatesSeverity = (ex, ctx) => {
            if (!ctx.isSevere) return false;
            const e = readExercise(ex);
            if (e.spineLoad === 'high' || e.metabolic >= 4) return true;
            const isControlled = !e.tempo.includes('dynamicznie') && !e.tempo.includes('fast');
            const isGentleLevel3 = e.difficulty === 3 && SEVERE_PAIN_LEVEL3_CATEGORIES.has(e.category) && isControlled && e.tempo !== '';
            if (e.difficulty > 2 && !isGentleLevel3) return true;
            return ctx.painZoneSet?.size > 0 && !e.zones.some((zone) => ctx.painZoneSet.has(zone));
        };

        // Jedyna decyzja o dopuszczeniu ćwiczenia: plan, protokoły, wymiana i biblioteka.
        const checkExerciseAvailability = (ex, ctx) => {
            const reject = (reason) => ({ allowed: false, reason });

            if (ctx.blockedIds?.has(ex.id)) return reject(DECISION_REASONS.BLACKLISTED);
            if (violatesRestrictions(ex, ctx)) return reject(DECISION_REASONS.PHYSICAL_RESTRICTION);
            if (violatesMedicalPrecaution(ex, ctx)) return reject(DECISION_REASONS.MEDICAL_PRECAUTION);
            if (violatesDiagnosis(ex, ctx)) return reject(DECISION_REASONS.DIAGNOSIS_CONTRAINDICATION);

            const e = readExercise(ex);
            if ((ctx.directions?.blocked || []).some((direction) => loadsDirection(e, direction))) return reject(DECISION_REASONS.BIOMECHANICS_MISMATCH);
            if (violatesSeverity(ex, ctx)) return reject(DECISION_REASONS.SEVERITY_FILTER);
            if (ctx.difficultyCap && e.difficulty > ctx.difficultyCap) return reject(DECISION_REASONS.TOO_HARD_CALCULATED);
            if (!checkEquipment(ex, ctx.userEquipment)) return reject(DECISION_REASONS.MISSING_EQUIPMENT);

            const isBiased = (ctx.directions?.biased || []).some((direction) => loadsDirection(e, direction));
            return { allowed: true, reason: isBiased ? DECISION_REASONS.DIRECTIONAL_BIAS : null };
        };

        return {
            buildClinicalContext,
            checkEquipment,
            violatesRestrictions,
            violatesDiagnosis,
            violatesSeverity,
            getKneeRomPolicy,
            passesTolerancePattern,
            checkExerciseAvailability,
            detectTolerancePattern
        };
    };

    return {
        DECISION_REASONS,
        KNOWN_POSITIONS,
        isRotationalPlane,
        findSafetyDataGaps,
        createClinicalRules
    };
})();

if (typeof globalThis !== 'undefined') {
    globalThis.__ClinicalRulesCore = ClinicalRulesCore;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = ClinicalRulesCore;
}
