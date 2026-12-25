-- Audyt medyczny 12.2026, skrypt C: 35 ćwiczeń, których nie obejmował pierwszy eksport (200 z 235).
-- Można uruchomić od razu po skrypcie A, przed wdrożeniem kodu albo po nim (Neon → SQL Editor → wklej cały plik).
--
-- Skrypt uzupełnia puste pola bezpieczeństwa, poprawia tempo i odcina złe progresje.
-- Niczego nie usuwa. Przed zmianą zapisuje kopię tabeli: exercises_kopia_przed_c.
-- Całość jest jedną transakcją. Jeżeli kontrola na końcu wykryje błąd, żadna zmiana nie zostanie zapisana.
--
-- Cofnięcie zmian:
--   UPDATE exercises e SET (name, description, default_tempo, max_recommended_reps, next_progression_id, spine_motion_profile,
--          metabolic_intensity, overhead_required, tolerance_tags, shoulder_load_level, knee_flexion_max_deg)
--        = (k.name, k.description, k.default_tempo, k.max_recommended_reps, k.next_progression_id, k.spine_motion_profile,
--          k.metabolic_intensity, k.overhead_required, k.tolerance_tags, k.shoulder_load_level, k.knee_flexion_max_deg)
--   FROM exercises_kopia_przed_c k WHERE k.id = e.id;

BEGIN;

CREATE TABLE IF NOT EXISTS exercises_kopia_przed_c AS TABLE exercises;

-- 1. Ruch kręgosłupa i intensywność. Intensywność była pusta we wszystkich 35, profil w 23.
--    Profil wynika z opisu ćwiczenia, intensywność z podobnych ćwiczeń, które już ją mają.
UPDATE exercises e SET spine_motion_profile = d.profil, metabolic_intensity = d.intensywnosc, updated_at = now()
FROM (VALUES
    ('supineAbdominalDrawingInManeuverHooklying', 'neutral', 1),
    ('supineAlternatingKneeToChest', 'lumbar_flexion_loaded', 1),
    ('supineAnklePumpsLegsElevated', 'neutral', 1),
    ('supineBentKneeFallout', 'neutral', 1),
    ('supineHeelSlides', 'neutral', 1),
    ('supineMarchingCore', 'neutral', 1),
    ('supinePelvicTiltAroundNeutral', 'neutral', 1),
    ('supinePelvicTilts', 'neutral', 1),
    ('supineResistedHipExtension', 'neutral', 1),
    ('supineSingleKneeFalloutCoreActivation', 'neutral', 1),
    ('supportedStandingHipExtension', 'neutral', 1),
    ('supportedStandingHipFlexion', 'neutral', 1),
    ('supportedStandingPelvicRotationTable', 'lumbar_rotation_loaded', 1),
    ('tallKneelingOverheadPress', 'neutral', 2),
    ('tallKneelingSingleArmLandminePress', 'neutral', 2),
    ('talocruralApGlideMobilization', 'neutral', 1),
    ('wallPushUpPlusStanding', 'neutral', 1),
    ('wallSitIsometric', 'neutral', 2),
    ('wallSlideSquat', 'neutral', 2),
    ('weightBearingDorsiflexionLunge', 'neutral', 1),
    ('weightBearingMWMTalocruralDorsiflexion', 'neutral', 1),
    ('wholeBodyTensionAndRelease', 'neutral', 1),
    ('wobbleBoardSingleLegBalance', 'neutral', 1),
    ('woodChop', 'lumbar_rotation_loaded', 2),
    ('yBalanceReach', 'neutral', 2),
    ('yogaCatCow', 'lumbar_flexion_loaded', 1),
    ('yogaChildsPoseBalasana', 'lumbar_flexion_loaded', 1),
    ('yogaDownwardDog', 'neutral', 2),
    ('yogaHappyBaby', 'lumbar_flexion_loaded', 1),
    ('yogaSavasana', 'neutral', 1),
    ('yogaSupineSpinalTwist', 'lumbar_rotation_loaded', 1),
    ('yogaToeSquat', 'neutral', 1),
    ('yogaTreePose', 'neutral', 1),
    ('yogaTriangle', 'lumbar_lateral_flexion_loaded', 1),
    ('yogaWarriorI', 'lumbar_extension_loaded', 2)
) AS d(id, profil, intensywnosc)
WHERE e.id = d.id;

-- 2. Pozostałe puste pola. Żaden opis z tej grupy nie wymaga trzymania rąk nad głową.
--    Pusta lista działa dla obu typów kolumny (text[] i jsonb).
UPDATE exercises SET overhead_required = false, updated_at = now()
WHERE overhead_required IS NULL
  AND id IN ('supineAlternatingKneeToChest', 'supineAnklePumpsLegsElevated', 'supineHeelSlides', 'supineMarchingCore',
             'supinePelvicTiltAroundNeutral', 'supineSingleKneeFalloutCoreActivation', 'wallSitIsometric',
             'weightBearingDorsiflexionLunge', 'weightBearingMWMTalocruralDorsiflexion', 'woodChop',
             'yogaChildsPoseBalasana', 'yogaSavasana', 'yogaTreePose');
UPDATE exercises SET tolerance_tags = (jsonb_populate_record(NULL::exercises, '{"tolerance_tags": []}'::jsonb)).tolerance_tags, updated_at = now()
WHERE tolerance_tags IS NULL;

-- 3. Bark: oba wyciskania i pies z głową w dół miały „małe obciążenie barku”, więc omijały blokadę przy bólu barku.
UPDATE exercises SET shoulder_load_level = 'high', updated_at = now() WHERE id = 'tallKneelingOverheadPress';
UPDATE exercises SET shoulder_load_level = 'medium', updated_at = now()
WHERE id IN ('tallKneelingSingleArmLandminePress', 'yogaDownwardDog');

-- 4. Kolano: siad na piętach to prawie pełne zgięcie, nie 90 stopni.
UPDATE exercises SET knee_flexion_max_deg = 140, updated_at = now()
WHERE id IN ('yogaChildsPoseBalasana', 'yogaToeSquat');

-- 5. Tempo: jedno odrzucane przez aplikację, jedno zbyt szybkie na spokojny ruch z oddechem.
UPDATE exercises SET default_tempo = '3-0-3: Obracaj miednicę wolno i w małym zakresie, barki trzymaj nieruchomo.', updated_at = now()
WHERE id = 'supportedStandingPelvicRotationTable';
UPDATE exercises SET default_tempo = '3-1-3: Na wydechu wolno zaokrąglij plecy, na wdechu wolno wróć i lekko unieś mostek. Nie dochodź do bólu.', updated_at = now()
WHERE id = 'yogaCatCow';

-- 6. Jedyne ćwiczenie bez żadnego limitu dawki.
UPDATE exercises SET max_recommended_reps = 12, updated_at = now()
WHERE id = 'supineResistedHipExtension' AND max_recommended_reps IS NULL AND max_recommended_duration IS NULL;

-- 7. Opis mówi o jednej nodze, a dawka nie jest liczona na stronę: druga noga mogła zostać pominięta.
UPDATE exercises SET description = description || ' Wykonuj powtórzenia naprzemiennie, raz jedną, raz drugą nogą.', updated_at = now()
WHERE id IN ('supineBentKneeFallout', 'supineHeelSlides') AND description NOT LIKE '%naprzemiennie%';

-- 8. Odcięte progresje: skok o dwa poziomy albo do łatwiejszego ćwiczenia.
UPDATE exercises SET next_progression_id = NULL, updated_at = now()
WHERE (id, next_progression_id) IN (
    ('supportedStandingHipFlexion', 'standingMarchInPlace'),
    ('wobbleBoardSingleLegBalance', 'yBalanceReach'),
    ('woodChop', 'suitcaseCarry'),
    ('yogaCatCow', 'lumbarLockedQuadrupedThoracicRotation'),
    ('yogaChildsPoseBalasana', 'lumbarLockedQuadrupedThoracicRotation'),
    ('yogaWarriorI', 'lateralStepDownFromBox')
);

-- 9. Ćwiczenie nie jest testem.
UPDATE exercises SET name = 'Y-Balance Reach (3 Directions)', updated_at = now() WHERE id = 'yBalanceReach';

-- Kontrola całej tabeli. Po skryptach A i C nie powinna zostać żadna z tych wad.
-- Błąd w tym bloku wycofuje cały skrypt, a komunikat podaje nazwy ćwiczeń.
DO $$
DECLARE
    wady text;
BEGIN
    SELECT string_agg(w.id || ' (' || w.wada || ')', ', ' ORDER BY w.id) INTO wady
    FROM (
        SELECT id, 'puste pole bezpieczeństwa' AS wada FROM exercises
        WHERE spine_motion_profile IS NULL OR metabolic_intensity IS NULL OR overhead_required IS NULL OR tolerance_tags IS NULL
        UNION ALL
        SELECT id, 'tempo' FROM exercises WHERE default_tempo IS NULL OR default_tempo !~ '^(\d+-\d+-[0-9Xx]+|Izometria): [^ ]'
        UNION ALL
        SELECT id, 'limit dawki' FROM exercises WHERE (max_recommended_duration IS NULL) = (max_recommended_reps IS NULL)
        UNION ALL
        SELECT e.id, 'progresja' FROM exercises e JOIN exercises n ON n.id = e.next_progression_id
        WHERE n.difficulty_level - e.difficulty_level NOT BETWEEN 0 AND 1
           OR (n.spine_load_level = 'high' AND e.spine_load_level = 'low')
    ) w;
    IF wady IS NOT NULL THEN
        RAISE EXCEPTION 'Kontrola nie przeszła, nic nie zapisano. Wady: %', wady;
    END IF;
END $$;

COMMIT;

-- Podgląd zmian.
SELECT e.id, k.spine_motion_profile AS profil_przed, e.spine_motion_profile AS profil_po,
       e.metabolic_intensity AS intensywnosc_po, k.shoulder_load_level AS bark_przed, e.shoulder_load_level AS bark_po,
       k.knee_flexion_max_deg AS kolano_przed, e.knee_flexion_max_deg AS kolano_po,
       k.next_progression_id AS progresja_przed, e.next_progression_id AS progresja_po,
       e.max_recommended_reps AS powtorzenia_po, e.default_tempo AS tempo_po, e.name AS nazwa_po
FROM exercises e JOIN exercises_kopia_przed_c k USING (id)
WHERE to_jsonb(e) - 'updated_at' IS DISTINCT FROM to_jsonb(k) - 'updated_at'
ORDER BY e.id;
