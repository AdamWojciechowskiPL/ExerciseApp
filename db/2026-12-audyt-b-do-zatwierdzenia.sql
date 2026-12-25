-- Audyt medyczny 12.2026, skrypt B: zmiany kliniczne.
--
-- NIE URUCHAMIAĆ PRZED ZATWIERDZENIEM PRZEZ FIZJOTERAPEUTĘ.
-- Sprawdzony na pełnej bazie 235 ćwiczeń.
-- Każda z części 1–8 wymaga zgody. Część niezatwierdzoną trzeba usunąć z pliku przed uruchomieniem.
--
--   Zatwierdzam części: 1 [ ]  2 [ ]  3 [ ]  4 [ ]  5 [ ]  6 [ ]  7 [ ]  8 [ ]
--   Imię i nazwisko, nr prawa wykonywania zawodu: ______________________   Data: ____________
--
-- Wymaga wcześniejszego uruchomienia skryptów A i C. Kopia tabeli: exercises_kopia_przed_b.

BEGIN;

CREATE TABLE IF NOT EXISTS exercises_kopia_przed_b AS TABLE exercises;

-- CZĘŚĆ 1. Krótkie izometrie jako powtórzenia × utrzymanie.
-- Dziś seria trwa 5–10 s (limit z bazy). Ta zmiana ZWIĘKSZA dawkę, dlatego nie ma jej w skrypcie A.
-- Do potwierdzenia: liczba powtórzeń i czas utrzymania.
UPDATE exercises e SET max_recommended_duration = NULL, max_recommended_reps = d.powtorzenia, default_tempo = d.tempo, updated_at = now()
FROM (VALUES
    ('isometricCervicalExtension', 5, '3-5-3: Narastaj z naciskiem do umiarkowanego oporu, przytrzymaj bez ruchu szyi i płynnie odpuść.'),
    ('isometricCervicalFlexion', 5, '3-5-3: Narastaj z naciskiem do umiarkowanego oporu, przytrzymaj bez ruchu szyi i płynnie odpuść.'),
    ('isometricCervicalLateralFlexion', 5, '3-5-3: Narastaj z naciskiem do umiarkowanego oporu, przytrzymaj bez ruchu szyi i płynnie odpuść.'),
    ('isometricCervicalRotation', 5, '3-5-3: Narastaj z naciskiem do umiarkowanego oporu, przytrzymaj bez ruchu szyi i płynnie odpuść.'),
    ('quadSetTowelRoll', 10, '3-5-3: Napnij udo i dociśnij kolano do wałka, przytrzymaj i powoli rozluźnij.'),
    ('seatedStraightLegRaiseHold', 6, '3-6-3: Unieś wyprostowaną nogę, przytrzymaj ze stabilnym tułowiem i powoli opuść.'),
    ('sidePlankKnees', 4, '3-8-3: Unieś biodra, utrzymaj prostą linię tułowia i oddychaj spokojnie, potem powoli opuść.'),
    ('sidePlankProgression', 4, '3-8-3: Unieś biodra, utrzymaj prostą linię ciała i oddychaj spokojnie, potem powoli opuść.'),
    ('supineAbdominalDrawingInManeuverHooklying', 10, '3-5-3: Delikatnie wciągnij dolną część brzucha, przytrzymaj, oddychając spokojnie, i powoli rozluźnij.')
) AS d(id, powtorzenia, tempo)
WHERE e.id = d.id;

-- CZĘŚĆ 2. Ćwiczenia, które mogą zginać odcinek lędźwiowy mimo oznaczenia „neutral”.
-- Pytanie: czy blokować je u osób, którym zginanie nasila ból, i przy osteoporozie?
-- Przy pochyleniach miednicy zakres jest mały i bez obciążenia; można zatwierdzić tylko część listy.
UPDATE exercises SET spine_motion_profile = 'lumbar_flexion_loaded', updated_at = now()
WHERE id IN ('piriformisStretch', 'standingPelvicTiltsWall', 'supinePelvicTilts', 'supinePelvicTiltAroundNeutral');

-- CZĘŚĆ 3. Nowe ćwiczenia, dziś nieobecne w bazie. Bez filmu.
-- Wzorcem każdego wiersza jest istniejące ćwiczenie; pola podane w JSON zastępują jego wartości.
INSERT INTO exercises
SELECT (jsonb_populate_record(e, n.pola || jsonb_build_object('created_at', now(), 'updated_at', now(),
        'youtube_url', NULL, 'animation_svg', NULL, 'next_progression_id', NULL, 'tolerance_tags', '[]'::jsonb))).*
FROM (VALUES
    ('standingMarchInPlace', '{
        "id": "walkingEasyPace", "name": "Easy-Pace Walking",
        "description": "Idź w tempie, przy którym możesz swobodnie rozmawiać. Wybierz równe podłoże i wygodne buty. Skróć krok albo zwolnij, jeżeli ból narasta. Przerwij przy bólu w klatce piersiowej, duszności, zawrotach głowy albo nowym drętwieniu lub osłabieniu nogi.",
        "equipment": [], "category_id": "conditioning_low_impact", "difficulty_level": 1,
        "max_recommended_duration": 900, "max_recommended_reps": null, "is_unilateral": false,
        "default_tempo": "1-0-1: Idź równym, swobodnym krokiem i oddychaj spokojnie.",
        "metabolic_intensity": 1, "impact_level": "low", "conditioning_style": "steady",
        "pain_relief_zones": ["low_back", "lumbar_general", "hip", "knee"], "goal_tags": ["conditioning", "function"]}'::jsonb),
    ('calfStretchOnStep', '{
        "id": "doubleLegCalfRaise", "name": "Double-Leg Calf Raise",
        "description": "Stań przy ścianie lub krześle i oprzyj się lekko dłońmi. Unieś pięty na wysokość bez bólu, zatrzymaj się na chwilę i wolno je opuść. Rozłóż ciężar równo na obie stopy. Przerwij przy ostrym bólu ścięgna Achillesa lub łydki.",
        "equipment": ["Wall"], "category_id": "calves", "difficulty_level": 1,
        "max_recommended_duration": null, "max_recommended_reps": 12, "is_unilateral": false,
        "default_tempo": "3-1-3: Unieś pięty powoli, zatrzymaj się na chwilę i wolno opuść.",
        "pain_relief_zones": ["ankle", "calves"], "goal_tags": ["strength", "function"]}'::jsonb),
    ('proneScapularRetraction', '{
        "id": "bandShoulderExternalRotation", "name": "Banded Shoulder External Rotation",
        "description": "Stań prosto, przyciśnij łokieć do boku i zegnij go do kąta prostego. Trzymaj gumę i odwróć przedramię na zewnątrz w zakresie bez bólu, potem wolno wróć. Nie unoś barku. Przerwij, jeżeli ból narasta lub schodzi do ręki.",
        "equipment": ["Resistance band"], "category_id": "scapular_stability", "difficulty_level": 2,
        "max_recommended_duration": null, "max_recommended_reps": 12, "is_unilateral": true,
        "position": "standing", "primary_plane": "transverse", "is_foot_loading": true, "overhead_required": false, "shoulder_load_level": "low",
        "default_tempo": "3-1-3: Odwróć przedramię na zewnątrz, zatrzymaj się na chwilę i wolno wróć.",
        "pain_relief_zones": ["shoulder", "shoulder_mobility"], "goal_tags": ["strength", "stability"]}'::jsonb),
    ('bandHipHingeStanding', '{
        "id": "dumbbellRomanianDeadliftLight", "name": "Light Dumbbell Romanian Deadlift",
        "description": "Weź dwa lekkie hantle i stań na szerokość bioder. Cofnij biodra przy lekko ugiętych kolanach, prowadząc ciężar blisko nóg. Plecy trzymaj w neutralnym ustawieniu. Wróć do stania, napinając pośladki. Przerwij, jeżeli ból pleców narasta albo schodzi do nogi.",
        "equipment": ["Dumbbells"], "difficulty_level": 3, "spine_load_level": "medium",
        "max_recommended_duration": null, "max_recommended_reps": 10,
        "default_tempo": "3-0-2: Cofnij biodra powoli, bez pauzy wróć do stania, plecy trzymaj neutralnie."}'::jsonb)
) AS n(wzorzec, pola)
JOIN exercises e ON e.id = n.wzorzec
WHERE NOT EXISTS (SELECT 1 FROM exercises x WHERE x.id = n.pola->>'id');

-- CZĘŚĆ 4. Etapy pośrednie w miejsce progresji odciętych skryptem A. Wymaga części 3.
UPDATE exercises e SET next_progression_id = p.nastepne, updated_at = now()
FROM (VALUES
    ('bandHipHingeStanding', 'dumbbellRomanianDeadliftLight'),
    ('plankHigh', 'frontPlankHipExtension'),
    ('openBookTSpine', 'quadrupedRotationStraightArmReach'),
    ('sidelyingMultifidusActivationBreathing', 'quadrupedAlternateArmLift')
) AS p(id, nastepne)
WHERE e.id = p.id;

-- CZĘŚĆ 5. Ostrzeżenie przy oddechu ze wstrzymaniem powietrza.
-- Wariant bez wstrzymania już istnieje: seatedCoherentBreathing55.
UPDATE exercises SET description = description || ' W ciąży, przy chorobie serca lub wysokim ciśnieniu nie wstrzymuj oddechu; wybierz równy oddech bez pauz.', updated_at = now()
WHERE id = 'boxBreathing' AND description NOT LIKE '%nie wstrzymuj oddechu%';

-- CZĘŚĆ 6. Podstawowe ćwiczenia pleców bez oznaczenia „plecy”. ROZSZERZA dostęp.
-- Przy silnym bólu aplikacja wybiera tylko ćwiczenia oznaczone dla bolesnego miejsca, więc tych ośmiu dziś nie proponuje.
-- Pytanie: czy proponować je osobom z silnym bólem pleców?
UPDATE exercises SET pain_relief_zones = (jsonb_populate_record(NULL::exercises, '{"pain_relief_zones": ["low_back", "lumbar_general"]}'::jsonb)).pain_relief_zones, updated_at = now()
WHERE id IN ('supineAbdominalDrawingInManeuverHooklying', 'supineBentKneeFallout', 'supineHeelSlides', 'supineMarchingCore',
             'supineSingleKneeFalloutCoreActivation', 'supportedStandingHipExtension', 'supportedStandingHipFlexion', 'yogaSavasana');

-- CZĘŚĆ 7. Ćwiczenia stabilizacji z neutralnymi plecami, zapisane w płaszczyźnie „wyprost”. ROZSZERZA dostęp.
-- Dziś są blokowane osobom, którym nasila ból odchylanie, choć opis zakazuje wyginania lędźwi.
-- Pytanie: czy dopuścić je tym osobom?
UPDATE exercises SET tolerance_tags = (jsonb_populate_record(NULL::exercises, '{"tolerance_tags": ["ok_for_extension_intolerant"]}'::jsonb)).tolerance_tags, updated_at = now()
WHERE id IN ('supineAbdominalDrawingInManeuverHooklying', 'supineHeelSlides', 'supineMarchingCore', 'supineResistedHipExtension');

-- CZĘŚĆ 8. Kąt zgięcia kolana. ROZSZERZA dostęp.
-- Wyprost biodra w staniu ma wpisane 90 stopni, choć opis nie przewiduje zginania kolana. Przy bólu kolana bywa blokowany.
-- Pytanie: czy przyjąć 20 stopni?
UPDATE exercises SET knee_flexion_max_deg = 20, updated_at = now()
WHERE id = 'supportedStandingHipExtension';

DO $$
DECLARE
    zle_progresje integer;
    zly_limit integer;
BEGIN
    IF to_regclass('exercises_kopia_przed_c') IS NULL THEN
        RAISE EXCEPTION 'Najpierw trzeba uruchomić skrypt C (2026-12-audyt-c-pozostale-35.sql). Nic nie zapisano.';
    END IF;
    SELECT count(*) INTO zle_progresje
    FROM exercises e JOIN exercises n ON n.id = e.next_progression_id
    WHERE n.difficulty_level - e.difficulty_level NOT BETWEEN 0 AND 1
       OR (n.spine_load_level = 'high' AND e.spine_load_level = 'low');
    SELECT count(*) INTO zly_limit FROM exercises WHERE (max_recommended_duration IS NULL) = (max_recommended_reps IS NULL);
    IF zle_progresje > 0 OR zly_limit > 0 THEN
        RAISE EXCEPTION 'Kontrola nie przeszła: progresje %, limity %. Nic nie zapisano.', zle_progresje, zly_limit;
    END IF;
END $$;

COMMIT;

SELECT id, name, max_recommended_duration, max_recommended_reps, default_tempo, spine_motion_profile, next_progression_id,
       pain_relief_zones, tolerance_tags, knee_flexion_max_deg
FROM exercises WHERE updated_at > (SELECT max(updated_at) FROM exercises_kopia_przed_b) ORDER BY id;
