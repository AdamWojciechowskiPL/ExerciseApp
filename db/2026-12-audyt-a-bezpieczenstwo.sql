-- Audyt medyczny 12.2026, skrypt A: zmiany techniczne i zaostrzające.
-- Można uruchomić od razu (Neon → SQL Editor → wklej cały plik). Kolejność: najpierw wdrożenie kodu, potem ten skrypt.
--
-- Skrypt niczego nie usuwa. Przed zmianą zapisuje kopię tabeli: exercises_kopia_przed_a.
-- Całość jest jedną transakcją. Jeżeli kontrola na końcu wykryje błąd, żadna zmiana nie zostanie zapisana.
--
-- Cofnięcie zmian:
--   UPDATE exercises e SET (name, default_tempo, max_recommended_duration, next_progression_id, spine_motion_profile, tolerance_tags)
--        = (k.name, k.default_tempo, k.max_recommended_duration, k.next_progression_id, k.spine_motion_profile, k.tolerance_tags)
--   FROM exercises_kopia_przed_a k WHERE k.id = e.id;

BEGIN;

CREATE TABLE IF NOT EXISTS exercises_kopia_przed_a AS TABLE exercises;

-- 1. Tempo 12 ćwiczeń. Dotychczasowe zapisy odrzucał walidator, więc użytkownik widział ogólny tekst
--    i nie dostawał ostrzeżenia przy ślizgach nerwowych.
UPDATE exercises e SET default_tempo = t.tempo, updated_at = now()
FROM (VALUES
    ('standingFencerStanceSciaticSlider', '3-0-3: Poruszaj się wolno, w granicy komfortu. Przerwij, jeżeli narasta drętwienie, mrowienie lub ból promieniujący.'),
    ('standingHeelOnStepSciaticNerveSlider', '3-0-3: Ruch stopy i głowy wykonuj wolno, w granicy komfortu. Przerwij, jeżeli narasta drętwienie, mrowienie lub ból promieniujący.'),
    ('standingHeelToeRockSciaticGlide', '3-0-3: Kołysz się spokojnie z pięty na palce i delikatnie ruszaj głową. Przerwij, jeżeli narasta drętwienie, mrowienie lub ból promieniujący.'),
    ('standingLegSwingSciaticFloss', '3-0-3: Prowadź nogę spokojnie, razem z ruchem szyi i stopy. Przerwij, jeżeli narasta drętwienie, mrowienie lub ból promieniujący.'),
    ('standingMiniSlumpSciaticGlide', '3-0-3: Wykonuj wolne ruchy w małym zakresie. Przerwij, jeżeli narasta drętwienie, mrowienie lub ból promieniujący.'),
    ('progressiveMuscleRelaxation', 'Izometria: Z wdechem delikatnie napnij wybraną grupę mięśni, z wydechem ją rozluźnij. Nie wstrzymuj powietrza.'),
    ('seatedArmSprint', '1-0-1: Poruszaj ramionami naprzemiennie, w równym rytmie, przy stabilnym tułowiu. Przerwij przy bólu lub zawrotach głowy.'),
    ('singleArmOverheadCarry', '2-0-2: Idź spokojnie w linii prostej i oddychaj swobodnie. Nie przechylaj tułowia, ciężar trzymaj nieruchomo nad głową.'),
    ('standingLateralSideStretchBreathing', '3-1-3: Wejdź w skłon boczny na wydechu, oddychaj spokojnie i wróć do pionu bez szarpania.'),
    ('standingOverheadReachBreathing', '3-0-3: Unoś ręce z wdechem, opuszczaj z długim wydechem. Nie unoś barków.'),
    ('standingPelvicClockRotation', '3-0-3: Poruszaj miednicą wolno i w małym zakresie, klatkę piersiową trzymaj nieruchomo.'),
    ('standingThoracicRotationBreathing', '3-1-3: Obróć tułów na wydechu, weź spokojny wdech i wróć do środka z kolejnym wydechem. Biodra trzymaj nieruchomo.')
) AS t(id, tempo)
WHERE e.id = t.id;

-- 2. Ruch kręgosłupa opisany w treści, a oznaczony jako „neutral”. Po zmianie ćwiczenia nie trafią
--    do osób, którym zginanie nasila ból, ani do osób z osteoporozą.
UPDATE exercises SET spine_motion_profile = 'lumbar_flexion_loaded', updated_at = now()
WHERE id IN ('seatedCatCowBreathingStretch', 'standingMiniSlumpSciaticGlide');

-- 3. Odcięte progresje: skok o dwa poziomy, na duże obciążenie kręgosłupa albo do łatwiejszego ćwiczenia.
UPDATE exercises SET next_progression_id = NULL, updated_at = now()
WHERE (id, next_progression_id) IN (
    ('bandHipHingeStanding', 'barbellRomanianDeadlift'),
    ('plankHigh', 'abWheelRollout'),
    ('lyingLegRaise', 'hangingLegRaise'),
    ('openBookTSpine', 'lumbarLockedQuadrupedThoracicRotation'),
    ('sidelyingMultifidusActivationBreathing', 'birdDog'),
    ('clamshellBanded', 'sideLyingHipAbduction'),
    ('farmersCarry', 'suitcaseCarry')
);

-- 4. Test wytrzymałości szyi do 60 s przestaje być testem: krótkie utrzymanie, nazwa bez słowa „test”.
UPDATE exercises SET name = 'Deep Neck Flexor Hold (Supine)', max_recommended_duration = 10, updated_at = now()
WHERE id = 'deepCervicalFlexorEnduranceTest';

-- 5. Nazwa sugerowała leczenie bólu korzeniowego.
UPDATE exercises SET name = 'Seated Slump Nerve Slider (Advanced)', updated_at = now()
WHERE id = 'advancedRadicularPainMobilization';

-- Kontrola zmian z tego skryptu. Błąd w tym bloku wycofuje cały skrypt.
-- Wady ćwiczeń, których skrypt nie dotyka, nie zatrzymują go; wypisuje je ostatnie zapytanie.
DO $$
DECLARE
    bledne_tempo integer;
    zle_progresje integer;
    zly_profil integer;
BEGIN
    SELECT count(*) INTO bledne_tempo
    FROM exercises e JOIN exercises_kopia_przed_a k USING (id)
    WHERE e.default_tempo IS DISTINCT FROM k.default_tempo
      AND e.default_tempo !~ '^(\d+-\d+-[0-9Xx]+|Izometria): [^ ]';
    SELECT count(*) INTO zle_progresje FROM exercises
    WHERE (id, next_progression_id) IN (
        ('bandHipHingeStanding', 'barbellRomanianDeadlift'),
        ('plankHigh', 'abWheelRollout'),
        ('lyingLegRaise', 'hangingLegRaise'),
        ('openBookTSpine', 'lumbarLockedQuadrupedThoracicRotation'),
        ('sidelyingMultifidusActivationBreathing', 'birdDog'),
        ('clamshellBanded', 'sideLyingHipAbduction'),
        ('farmersCarry', 'suitcaseCarry')
    );
    SELECT count(*) INTO zly_profil FROM exercises
    WHERE id IN ('seatedCatCowBreathingStretch', 'standingMiniSlumpSciaticGlide')
      AND spine_motion_profile IS DISTINCT FROM 'lumbar_flexion_loaded';

    IF bledne_tempo > 0 OR zle_progresje > 0 OR zly_profil > 0 THEN
        RAISE EXCEPTION 'Kontrola nie przeszła: tempo %, progresje %, profil %. Nic nie zapisano.', bledne_tempo, zle_progresje, zly_profil;
    END IF;
END $$;

COMMIT;

-- Podgląd zmian.
SELECT e.id, k.default_tempo AS tempo_przed, e.default_tempo AS tempo_po,
       k.next_progression_id AS progresja_przed, e.next_progression_id AS progresja_po,
       k.spine_motion_profile AS profil_przed, e.spine_motion_profile AS profil_po,
       k.name AS nazwa_przed, e.name AS nazwa_po
FROM exercises e JOIN exercises_kopia_przed_a k USING (id)
WHERE (e.default_tempo, e.next_progression_id, e.spine_motion_profile, e.name, e.max_recommended_duration)
      IS DISTINCT FROM (k.default_tempo, k.next_progression_id, k.spine_motion_profile, k.name, k.max_recommended_duration)
ORDER BY e.id;

-- Pozostałe wady w bazie. Ten skrypt ich nie zmienia; wymagają osobnego przeglądu.
SELECT e.id, 'tempo odrzucane przez aplikację' AS wada, e.default_tempo AS wartosc
FROM exercises e WHERE e.default_tempo !~ '^(\d+-\d+-[0-9Xx]+|Izometria): [^ ]'
UNION ALL
SELECT e.id, 'progresja: poziom ' || e.difficulty_level || ' -> ' || n.difficulty_level
       || ', obciążenie kręgosłupa ' || e.spine_load_level || ' -> ' || n.spine_load_level, n.id
FROM exercises e JOIN exercises n ON n.id = e.next_progression_id
WHERE n.difficulty_level - e.difficulty_level NOT BETWEEN 0 AND 1
   OR (n.spine_load_level = 'high' AND e.spine_load_level = 'low')
ORDER BY 1;
