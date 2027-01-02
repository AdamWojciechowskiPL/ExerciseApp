// ExerciseApp/shared/exercise-dictionary.js
// Pola ćwiczenia i dozwolone wartości (klucze jak kolumny tabeli exercises): wspólne dla formularza, Atlasu i serwera.

const ExerciseDictionary = (() => {
    const LOADS = { low: 'Małe', medium: 'Średnie', high: 'Duże' };
    const YES_NO = { true: 'Tak', false: 'Nie' };

    const OPTIONS = {
        category_id: {
            ankle_mobility: 'Mobilność kostki',
            balance_proprioception: 'Równowaga i czucie głębokie',
            breathing: 'Oddech',
            calves: 'Łydki',
            cervical_motor_control: 'Kontrola szyi',
            conditioning_low_impact: 'Kondycja bez podskoków',
            core_anti_extension: 'Tułów: przeciw wyprostowi',
            core_anti_flexion: 'Tułów: przeciw zgięciu',
            core_anti_lateral_flexion: 'Tułów: przeciw zgięciu w bok',
            core_anti_rotation: 'Tułów: przeciw rotacji',
            core_stability: 'Stabilność tułowia',
            eccentric_control: 'Kontrola ekscentryczna',
            glute_activation: 'Aktywacja pośladków',
            hip_extension: 'Wyprost biodra',
            hip_flexor_stretch: 'Rozciąganie zginaczy biodra',
            hip_mobility: 'Mobilność biodra',
            knee_stability: 'Stabilność kolana',
            lumbar_extension_mobility: 'Mobilność: wyprost lędźwi',
            muscle_relaxation: 'Rozluźnianie mięśni',
            nerve_flossing: 'Neuromobilizacja',
            patellofemoral_control: 'Kontrola rzepki',
            scapular_stability: 'Stabilność łopatki',
            spine_mobility: 'Mobilność kręgosłupa',
            terminal_knee_extension: 'Końcowy wyprost kolana',
            thoracic_mobility: 'Mobilność odcinka piersiowego',
            vmo_activation: 'Aktywacja głowy przyśrodkowej (VMO)'
        },
        equipment: {
            'Exercise mat': 'Mata',
            Wall: 'Ściana',
            Chair: 'Krzesło',
            Step: 'Stopień / podest',
            'Resistance band': 'Guma oporowa',
            'Mini band': 'Mini band (krótka guma)',
            Dumbbells: 'Hantle',
            Kettlebells: 'Kettlebell',
            Barbell: 'Sztanga',
            'Cable machine': 'Wyciąg',
            'Landmine attachment': 'Uchwyt landmine',
            'Pull-up bar': 'Drążek',
            'Ab wheel': 'Kółko do brzucha',
            'Foam roller': 'Wałek (roller)',
            'Wobble Board': 'Deska balansowa',
            Bench: 'Ławka',
            Bed: 'Łóżko',
            Table: 'Stół',
            Desk: 'Biurko',
            Dowel: 'Kij',
            Towel: 'Ręcznik',
            Pillow: 'Poduszka'
        },
        position: {
            supine: 'Leżenie na plecach',
            prone: 'Leżenie na brzuchu',
            side_lying: 'Leżenie bokiem',
            quadruped: 'Klęk podparty',
            kneeling: 'Klęk obunóż',
            half_kneeling: 'Klęk jednonóż',
            sitting: 'Siedząc',
            standing: 'Stojąc'
        },
        primary_plane: {
            sagittal: 'Strzałkowa',
            frontal: 'Czołowa',
            transverse: 'Poprzeczna',
            multi: 'Wielopłaszcz.',
            flexion: 'Zgięcie',
            extension: 'Wyprost',
            rotation: 'Rotacja',
            lateral_flexion: 'Zgięcie w bok'
        },
        spine_motion_profile: {
            neutral: 'Neutralny',
            lumbar_flexion_loaded: 'Zgięcie lędźwi pod obciążeniem',
            lumbar_extension_loaded: 'Wyprost lędźwi pod obciążeniem',
            lumbar_rotation_loaded: 'Rotacja lędźwi pod obciążeniem',
            lumbar_lateral_flexion_loaded: 'Zgięcie lędźwi w bok pod obciążeniem',
            thoracic_rotation_loaded: 'Rotacja odcinka piersiowego pod obciążeniem'
        },
        spine_load_level: LOADS,
        knee_load_level: LOADS,
        shoulder_load_level: LOADS,
        impact_level: LOADS,
        is_foot_loading: YES_NO,
        overhead_required: YES_NO,
        is_unilateral: YES_NO,
        tolerance_tags: { ok_for_flexion_intolerant: 'Zgięcia', ok_for_extension_intolerant: 'Wyprostu' },
        conditioning_style: { none: 'Zwykłe', interval: 'Interwał', steady: 'Ciągłe' },
        goal_tags: {
            strength: 'Siła',
            stability: 'Stabilność',
            mobility: 'Mobilność',
            posture: 'Postawa',
            function: 'Sprawność na co dzień',
            conditioning: 'Kondycja',
            hypertrophy: 'Masa mięśniowa',
            fat_loss: 'Redukcja tkanki tłuszczowej'
        },
        pain_relief_zones: {
            low_back: 'Dolny odcinek pleców',
            lumbar_general: 'Lędźwie',
            lumbosacral: 'Lędźwiowo-krzyżowy',
            si_joint: 'Staw krzyżowo-biodrowy',
            sciatica: 'Rwa kulszowa',
            lumbar_radiculopathy: 'Korzenie lędźwiowe',
            piriformis: 'Mięsień gruszkowaty',
            hip: 'Biodro',
            glute: 'Pośladek',
            knee: 'Kolano',
            knee_anterior: 'Przód kolana',
            patella: 'Rzepka',
            knee_stability: 'Stabilność kolana',
            calves: 'Łydki',
            ankle: 'Kostka',
            foot: 'Stopa',
            plantar_fascia: 'Rozcięgno podeszwowe',
            thoracic: 'Odcinek piersiowy',
            posture: 'Postawa',
            cervical: 'Szyja',
            neck_general: 'Kark',
            upper_traps: 'Górna część czworobocznego',
            shoulder: 'Bark',
            shoulder_mobility: 'Mobilność barku'
        }
    };

    const SECTIONS = {
        basic: 'Podstawowe',
        dose: 'Dawka i tempo',
        safety: 'Bezpieczeństwo',
        goals: 'Cele i strefy bólu',
        progression: 'Progresja',
        media: 'Wideo, animacja, Garmin'
    };

    // type: text | choice (jedna z OPTIONS) | boolean | list (wiele z OPTIONS) | integer | interval | svg
    const FIELDS = {
        name: { section: 'basic', type: 'text', label: 'Nazwa', isRequired: true, max: 120 },
        description: { section: 'basic', type: 'text', label: 'Opis', isRequired: true, max: 2000 },
        category_id: { section: 'basic', type: 'choice', label: 'Kategoria', isRequired: true },
        difficulty_level: { section: 'basic', type: 'integer', label: 'Trudność', isRequired: true, min: 1, max: 5 },
        equipment: { section: 'basic', type: 'list', label: 'Sprzęt' },

        max_recommended_reps: { section: 'dose', type: 'integer', label: 'Maksimum w serii (powtórzenia)', min: 1, max: 100 },
        max_recommended_duration: { section: 'dose', type: 'integer', label: 'Maksimum w serii (sekundy)', min: 5, max: 3600 },
        is_unilateral: { section: 'dose', type: 'boolean', label: 'Osobno na stronę', isRequired: true },
        default_tempo: { section: 'dose', type: 'text', label: 'Tempo', isRequired: true, max: 300 },
        tempo_control: { section: 'dose', type: 'text', label: 'Kontrola', max: 300 },
        tempo_mobility: { section: 'dose', type: 'text', label: 'Mobilność', max: 300 },
        tempo_capacity: { section: 'dose', type: 'text', label: 'Wytrzymałość', max: 300 },
        tempo_strength: { section: 'dose', type: 'text', label: 'Siła', max: 300 },
        tempo_metabolic: { section: 'dose', type: 'text', label: 'Kondycja', max: 300 },
        tempo_rehab: { section: 'dose', type: 'text', label: 'Rehabilitacja', max: 300 },
        conditioning_style: { section: 'dose', type: 'choice', label: 'Styl', isRequired: true },
        recommended_interval_sec: { section: 'dose', type: 'interval', label: 'Praca i przerwa', min: 0, max: 600 },
        metabolic_intensity: { section: 'dose', type: 'integer', label: 'Intensywność', isRequired: true, min: 1, max: 5 },

        position: { section: 'safety', type: 'choice', label: 'Pozycja', isRequired: true },
        primary_plane: { section: 'safety', type: 'choice', label: 'Płaszczyzna ruchu', isRequired: true },
        spine_motion_profile: { section: 'safety', type: 'choice', label: 'Ruch kręgosłupa', isRequired: true },
        spine_load_level: { section: 'safety', type: 'choice', label: 'Obciążenie kręgosłupa', isRequired: true },
        knee_load_level: { section: 'safety', type: 'choice', label: 'Obciążenie kolan', isRequired: true },
        knee_flexion_max_deg: { section: 'safety', type: 'integer', label: 'Największe zgięcie kolana (stopnie)', min: 0, max: 150 },
        shoulder_load_level: { section: 'safety', type: 'choice', label: 'Obciążenie barków', isRequired: true },
        impact_level: { section: 'safety', type: 'choice', label: 'Wstrząsy i podskoki', isRequired: true },
        is_foot_loading: { section: 'safety', type: 'boolean', label: 'Obciąża stopę', isRequired: true },
        overhead_required: { section: 'safety', type: 'boolean', label: 'Ruch ponad głową', isRequired: true },
        tolerance_tags: { section: 'safety', type: 'list', label: 'Dobre przy nietolerancji' },

        goal_tags: { section: 'goals', type: 'list', label: 'Cele' },
        pain_relief_zones: { section: 'goals', type: 'list', label: 'Strefy bólu' },

        next_progression_id: { section: 'progression', type: 'reference', label: 'Następne, trudniejsze ćwiczenie' },

        youtube_url: { section: 'media', type: 'text', label: 'Film YouTube', max: 200 },
        animation_svg: { section: 'media', type: 'svg', label: 'Animacja' },
        garmin_category: { section: 'media', type: 'integer', label: 'Garmin: kategoria', min: 0, max: 65534 },
        garmin_exercise: { section: 'media', type: 'integer', label: 'Garmin: ćwiczenie', min: 0, max: 65534 }
    };

    const isEmpty = (value) => value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

    /** Braki w rekordzie: [{ field, message }]. Puste pole nigdy nie dostaje wartości domyślnej. */
    function findMissing(record) {
        const missing = Object.entries(FIELDS)
            .filter(([key, { isRequired }]) => isRequired && isEmpty(record[key]))
            .map(([field, { type }]) => ({ field, message: ['text', 'integer'].includes(type) ? 'Uzupełnij pole.' : 'Wybierz wartość.' }));
        const add = (field, message) => missing.push({ field, message });

        if (isEmpty(record.max_recommended_reps) && isEmpty(record.max_recommended_duration)) {
            add('max_recommended_reps', 'Podaj maksimum w serii: powtórzenia albo czas.');
        }
        if (record.conditioning_style === 'interval' && [record.recommended_interval_sec?.work, record.recommended_interval_sec?.rest].some(isEmpty)) {
            add('recommended_interval_sec', 'Podaj czas pracy i przerwy.');
        }
        if (['medium', 'high'].includes(record.knee_load_level) && isEmpty(record.knee_flexion_max_deg)) {
            add('knee_flexion_max_deg', 'Przy średnim i dużym obciążeniu kolan podaj kąt zgięcia.');
        }
        return missing;
    }

    return { FIELDS, OPTIONS, SECTIONS, findMissing, isEmpty };
})();

if (typeof globalThis !== 'undefined') {
    globalThis.__ExerciseDictionary = ExerciseDictionary;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = ExerciseDictionary;
}
