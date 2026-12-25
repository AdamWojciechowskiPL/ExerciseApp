// ExerciseApp/shared/clinical-core/triage.js
// Jedno źródło poziomów pilności dla przeglądarki i serwera.
// Przypisanie objawów do poziomów wymaga zatwierdzenia przez lekarza (docs/mdr-notatka.md).

const ClinicalTriage = (() => {
    const LEVELS = Object.freeze({ IMMEDIATE: 'immediate', URGENT: 'urgent', PLANNED: 'planned' });
    const LEVEL_ORDER = [LEVELS.PLANNED, LEVELS.URGENT, LEVELS.IMMEDIATE];

    // clearable: stan, który nadal trwa po konsultacji, więc wystarcza potwierdzona zgoda lekarza.
    const CODES = Object.freeze({
        cauda_equina_symptoms: { level: LEVELS.IMMEDIATE, label: 'Problemy z oddawaniem moczu lub stolca albo drętwienie krocza' },
        progressive_neuro_deficit: { level: LEVELS.IMMEDIATE, label: 'Nowe lub narastające osłabienie, drętwienie albo trudności z chodzeniem' },
        trauma_major_recent: { level: LEVELS.IMMEDIATE, label: 'Świeży, poważny uraz (np. wypadek, upadek z wysokości) i silny ból' },
        neck_vascular_symptoms: { level: LEVELS.IMMEDIATE, label: 'Nagły, silny ból głowy lub szyi, podwójne widzenie, zaburzenia mowy, połykania lub równowagi' },
        calf_dvt_suspected: { level: LEVELS.URGENT, label: 'Jedna łydka obrzęknięta, zaczerwieniona, cieplejsza lub bolesna bez wyraźnej przyczyny' },
        infection_risk_significant: { level: LEVELS.URGENT, label: 'Ból z gorączką lub dreszczami albo przy obniżonej odporności' },
        minor_trauma_high_fragility: { level: LEVELS.URGENT, label: 'Ból po niewielkim urazie u osoby z kruchymi kośćmi, w starszym wieku lub przyjmującej steroidy' },
        night_rest_pain_unrelenting: { level: LEVELS.URGENT, label: 'Stały ból nocny, który nie ustępuje w żadnej pozycji' },
        new_pain_after_cancer: { level: LEVELS.URGENT, label: 'Nowy, niewyjaśniony ból u osoby po chorobie nowotworowej lub w jej trakcie' },
        hot_swollen_joint: { level: LEVELS.URGENT, label: 'Gorący, zaczerwieniony i obrzęknięty staw' },
        knee_unable_to_bear_weight: { level: LEVELS.URGENT, label: 'Nie mogę stanąć na bolącej nodze' },
        myelopathy_symptoms: { level: LEVELS.URGENT, label: 'Niezgrabność dłoni, chwiejny chód albo „prąd” wzdłuż kręgosłupa przy pochylaniu głowy' },
        chest_pain_exertional: { level: LEVELS.URGENT, label: 'Ból w klatce piersiowej podczas wysiłku' },
        syncope_exertional: { level: LEVELS.URGENT, label: 'Omdlenia lub zasłabnięcia podczas wysiłku' },
        dyspnea_disproportionate: { level: LEVELS.URGENT, label: 'Duszność nieproporcjonalna do wysiłku lub w spoczynku' },
        unexplained_weight_loss: { level: LEVELS.PLANNED, label: 'Niewyjaśniona utrata masy ciała' },
        knee_locking_giving_way: { level: LEVELS.PLANNED, label: 'Kolano się blokuje albo ucieka' },
        recent_cardiac_event: { level: LEVELS.PLANNED, label: 'Niedawny incydent sercowy lub brak zgody lekarza na wysiłek' },
        uncontrolled_hypertension: { level: LEVELS.PLANNED, label: 'Niekontrolowane nadciśnienie' },
        oncologic_history_or_cancer_suspicion: { level: LEVELS.PLANNED, label: 'Wywiad onkologiczny lub podejrzenie nowotworu' },
        fracture_risk_osteoporosis_steroids: { level: LEVELS.PLANNED, label: 'Osteoporoza, przewlekłe steroidy lub podejrzenie złamania' },
        pregnancy_postpartum: { level: LEVELS.PLANNED, label: 'Ciąża lub pierwsze 12 tygodni po porodzie', clearable: true },
        recent_surgery_12w: { level: LEVELS.PLANNED, label: 'Operacja w ostatnich 12 tygodniach', clearable: true },
        cardiometabolic_inactive: { level: LEVELS.PLANNED, label: 'Choroba serca, metaboliczna lub nerek przy braku regularnej aktywności', clearable: true },
        age_under_18: { level: LEVELS.PLANNED, label: 'Wiek poniżej 18 lat' }
    });

    const LEVEL_COPY = Object.freeze({
        immediate: {
            title: 'Zadzwoń pod 112 lub jedź na SOR',
            body: 'Zaznaczone objawy mogą wymagać natychmiastowej pomocy. Nie prowadź samochodu. Nie ćwicz.',
            callEmergency: true
        },
        urgent: {
            title: 'Skontaktuj się dziś z lekarzem',
            body: 'Zaznaczone objawy wymagają oceny lekarza jeszcze tego samego dnia. Wieczorem, w nocy i w święta działa nocna i świąteczna opieka zdrowotna. Jeżeli objawy się nasilą, zadzwoń pod 112. Nie ćwicz.',
            callEmergency: true
        },
        planned: {
            title: 'Najpierw konsultacja z lekarzem',
            body: 'Zanim zaczniesz ćwiczyć z aplikacją, omów te odpowiedzi z lekarzem. Jeżeli pojawią się nowe lub silne objawy, nie czekaj na umówioną wizytę.',
            callEmergency: false
        }
    });

    const GENERAL_RED_FLAGS = [
        'cauda_equina_symptoms', 'progressive_neuro_deficit', 'trauma_major_recent', 'minor_trauma_high_fragility',
        'infection_risk_significant', 'night_rest_pain_unrelenting', 'new_pain_after_cancer', 'unexplained_weight_loss'
    ];
    const LIMB_JOINTS = ['knee', 'ankle', 'hip', 'shoulder'];
    const RED_FLAGS_BY_LOCATION = [
        { locations: ['calf', 'knee', 'ankle', 'thigh', 'sciatica'], flags: ['calf_dvt_suspected'] },
        { locations: ['knee'], flags: ['knee_unable_to_bear_weight', 'knee_locking_giving_way'] },
        { locations: ['neck', 'cervical'], flags: ['neck_vascular_symptoms', 'myelopathy_symptoms'] },
        { locations: LIMB_JOINTS, flags: ['hot_swollen_joint'] }
    ];
    // Krótka lista na dzień z bardzo silnym bólem i na ocenę następnego dnia.
    const ACUTE_CHECK_FLAGS = [
        'cauda_equina_symptoms', 'progressive_neuro_deficit', 'trauma_major_recent', 'infection_risk_significant', 'night_rest_pain_unrelenting'
    ];

    const uniqueKnownCodes = (codes) => [...new Set((Array.isArray(codes) ? codes : [])
        .map((code) => String(code || '').trim().toLowerCase())
        .filter((code) => Object.hasOwn(CODES, code)))];

    const getRedFlagsForLocations = (painLocations = []) => {
        const locations = Array.isArray(painLocations) ? painLocations : [];
        const extra = RED_FLAGS_BY_LOCATION
            .filter((group) => group.locations.some((loc) => locations.includes(loc)))
            .flatMap((group) => group.flags);
        return [...new Set([...GENERAL_RED_FLAGS, ...extra])];
    };

    const getLevel = (codes) => uniqueKnownCodes(codes)
        .map((code) => CODES[code].level)
        .sort((a, b) => LEVEL_ORDER.indexOf(b) - LEVEL_ORDER.indexOf(a))[0] || null;

    const buildSafetyBlock = (codes, now = new Date()) => {
        const flags = uniqueKnownCodes(codes);
        if (flags.length === 0) return null;
        return { level: getLevel(flags), flags, created_at: new Date(now).toISOString() };
    };

    const mergeSafetyBlocks = (current, incoming) => {
        const flags = uniqueKnownCodes([...(current?.flags || []), ...(incoming?.flags || [])]);
        if (flags.length === 0) return null;
        // Nowy objaw odnawia datę: zgoda lekarza dotycząca wcześniejszych objawów przestaje pasować.
        const currentFlags = uniqueKnownCodes(current?.flags);
        const hasNewFlag = flags.some((flag) => !currentFlags.includes(flag));
        const createdAt = (hasNewFlag && incoming?.created_at) || current?.created_at || incoming?.created_at;
        const parsed = createdAt ? new Date(createdAt) : new Date();
        return buildSafetyBlock(flags, Number.isNaN(parsed.getTime()) ? new Date() : parsed);
    };

    // Objaw zawsze wygrywa z odpowiedzią „żadne z powyższych”.
    const collectBlockingCodes = (answers = {}) => {
        const redFlags = (Array.isArray(answers.red_flags) ? answers.red_flags : []).filter((flag) => flag !== 'none');
        const clearance = answers.exercise_medical_clearance || {};
        const conditions = Array.isArray(answers.health_conditions) ? answers.health_conditions : [];
        const hasClinicianClearance = answers.clinician_clearance === true;
        const codes = [...redFlags];

        ['chest_pain_exertional', 'syncope_exertional', 'dyspnea_disproportionate', 'recent_cardiac_event', 'uncontrolled_hypertension']
            .forEach((field) => { if (clearance[field] === true) codes.push(field); });

        if (answers.age_group === 'under_18') codes.push('age_under_18');
        if (Number(answers.screening_version) >= 2 && !hasClinicianClearance) {
            ['pregnancy_postpartum', 'recent_surgery_12w'].forEach((code) => { if (conditions.includes(code)) codes.push(code); });
            const hasCondition = ['cvd', 'metabolic', 'renal'].some((field) => clearance[field] === true);
            if (hasCondition && ['inactive', 'light_regular'].includes(answers.current_activity_status)) codes.push('cardiometabolic_inactive');
        }
        return uniqueKnownCodes(codes);
    };

    return {
        LEVELS,
        CODES,
        LEVEL_COPY,
        ACUTE_CHECK_FLAGS,
        getRedFlagsForLocations,
        getLevel,
        buildSafetyBlock,
        mergeSafetyBlocks,
        collectBlockingCodes
    };
})();

if (typeof globalThis !== 'undefined') {
    globalThis.__ClinicalTriage = ClinicalTriage;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = ClinicalTriage;
}
