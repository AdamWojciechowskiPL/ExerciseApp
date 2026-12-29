-- Audyt medyczny 12.2026, skrypt E: progresje ćwiczeń (kolumna next_progression_id).
-- Przygotowany na zrzucie 239 ćwiczeń (z czterema dodanymi skryptem B; ostatnia zmiana w danych: 27.12.2026).
-- Dobór według ogólnych zasad fizjoterapii. Nie zatwierdził go fizjoterapeuta.
-- Uruchomienie: Neon → SQL Editor → wklej cały plik.
--
-- Zmienia tylko next_progression_id i updated_at. Kopia tabeli: exercises_kopia_przed_e.
-- Całość jest jedną transakcją. Jeżeli baza różni się od zrzutu, skrypt niczego nie zapisze i poda nazwy ćwiczeń.
-- Można go uruchomić ponownie.
--
-- Jak aplikacja używa tej kolumny (netlify/functions/_amps-engine.js):
--   w górę: dwie kolejne oceny „łatwe” bez bólu → w planie pojawia się next_progression_id,
--   w dół:  powtórzona ocena „trudne” → ćwiczenie, które wskazuje na bieżące (przy kilku: o najwyższym poziomie).
-- Błędne powiązanie szkodzi więc w obie strony.
--
-- Zasady doboru:
--   1. Ten sam wzorzec ruchu, ta sama grupa mięśni i ten sam cel.
--   2. Poziom trudności taki sam albo o 1 wyższy. Taki sam tylko wtedy, gdy wariant jest wyraźnie trudniejszy.
--   3. Bez skoku z małego na duże obciążenie kręgosłupa, kolana lub barku.
--   4. Rozciąganie i mobilizacja nie przechodzą automatycznie w ćwiczenie siłowe.
--   5. Gdy nie ma dobrego następnika, pole zostaje puste.
--
-- Cofnięcie zmian:
--   UPDATE exercises e SET next_progression_id = k.next_progression_id, updated_at = now()
--   FROM exercises_kopia_przed_e k WHERE k.id = e.id AND e.next_progression_id IS DISTINCT FROM k.next_progression_id;

BEGIN;

CREATE TABLE IF NOT EXISTS exercises_kopia_przed_e AS TABLE exercises;

CREATE TEMP TABLE progresje_e (id text PRIMARY KEY, bylo text, ma_byc text, powod text NOT NULL) ON COMMIT DROP;

-- CZĘŚĆ 1. Powiązania usunięte: następne ćwiczenie ma inny cel albo jest niebezpieczne jako automatyczna zamiana.
INSERT INTO progresje_e VALUES
('StandingSoleusStretch', 'calfStretchOnStep', NULL, 'Inny mięsień: płaszczkowaty (kolano ugięte) → brzuchaty (kolano proste).'),
('hipFlexorStretchHalfKneeling', 'yogaWarriorI', NULL, 'Rozciąganie w klęku → wykrok z obciążonym wyprostem lędźwi.'),
('singleArmOverheadCarry', 'overheadWalkingLunge', NULL, 'Spacer z ciężarem → wykroki z ciężarem nad głową, bez sprawdzenia, czy kolano jest gotowe.'),
('barbellRomanianDeadlift', 'singleLegRomanianDeadliftContralateral', NULL, 'Przy cofaniu aplikacja mogła podać sztangę i duże obciążenie kręgosłupa jako „łatwiejszy” wariant.'),
('scapularClockWallBand', 'pushUpPlus', NULL, 'Ruch łopatki z gumą przy ścianie → pełny podpór, z pominięciem wersji na kolanach.');

-- CZĘŚĆ 2. Powiązania zmienione: zły wzorzec ruchu, pominięty etap albo brak wzrostu trudności.
INSERT INTO progresje_e VALUES
-- neuromobilizacja
('femoralNerveSliderSupine', 'advancedRadicularPainMobilization', 'halfKneelingFemoralNerveSlider', 'Inny nerw: udowy → kulszowy. Zostaje nerw udowy.'),
('sciaticNerveSliderSupine', 'advancedRadicularPainMobilization', 'seatedSciaticNerveSliderHeadToToe', 'Pominięty etap: przed pozycją z zaokrąglonymi plecami powinien być ślizg w siadzie prostym.'),
('standingLegSwingNerveFloss', 'advancedRadicularPainMobilization', 'standingLegSwingSciaticFloss', 'Pominięte etapy. Najpierw ten sam wymach z większym napięciem nerwu.'),
-- tułów
('quadrupedAlternateArmLift', 'bearPlankQuadrupedHover', 'birdDog', 'Unoszenie samej ręki to część bird dog.'),
('plankHigh', 'frontPlankHipExtension', 'plankBentKneeHipExtension', 'Podpór na dłoniach pozostaje na dłoniach; poprzedni następnik jest na przedramionach.'),
('standingAntiExtensionHoldWithWall', 'plankForearm', 'highPlankKneesDown', 'Pominięty etap podporu na kolanach.'),
-- biodro
('bodyweightGluteBridge', 'barbellHipThrust', 'singleLegGluteBridge', 'Najpierw mostek na jednej nodze, bez sprzętu; sztanga dopiero po nim.'),
-- kolano
('boxSquatNeutralSpine', 'skaterSquatRearFootHover', 'splitSquatBodyweight', 'Przysiad na dwóch nogach → na jednej, bez etapu w wykroku.'),
('bodyweightReverseLunge', 'multiDirectionalLungeMatrix', 'forwardLungeErectTrunk', 'Wykrok w tył mniej obciąża kolano. Przed wykrokami wielokierunkowymi powinien być wykrok w przód.'),
('forwardStepUp', 'lowStepUpKneeDrive', 'lateralStepUp', 'Ćwiczenie siłowe → interwał kondycyjny na niskim stopniu. Zostaje wejście siłowe, trudniejsze w bok.'),
-- kondycja
('seatedArmSprint', 'seatedBoxingPunches', 'seatedBandRowSprints', 'Następnik był lżejszy (intensywność 4 → 3).'),
('standingMarchArmDrive', 'standingLowImpactStepJack', 'standingToeTapsToStep', 'Marsz → krok w bok. Zostaje ruch w przód z unoszeniem nogi, dalej wejście na stopień.'),
('standingLowImpactStepJack', 'standingToeTapsToStep', 'standingLowImpactSkaterStep', 'Krok w bok → ruch w przód, bez wzrostu trudności. Zostaje ruch w bok.'),
-- odcinek piersiowy
('standingWallThoracicExtension', 'serratusWallSlideStanding', 'standingWallAngels', 'Wyprost piersiowy → aktywacja zębatego. Zostaje wyprost piersiowy, z dodanym ruchem ramion.');

-- CZĘŚĆ 3. Uzupełnione puste pola: następne ćwiczenie już jest w bazie.
INSERT INTO progresje_e VALUES
-- tułów
('supineHeelSlides', NULL, 'supineMarchingCore', 'Stopa na podłożu → stopa uniesiona.'),
('supineBentKneeFallout', NULL, 'supineMarchingCore', 'Kontrola miednicy: stopa na podłożu → stopa uniesiona.'),
('supineSingleKneeFalloutCoreActivation', NULL, 'supineMarchingCore', 'Jak wyżej; ćwiczenie jest niemal takie samo jak supineBentKneeFallout.'),
('supineMarchingCore', NULL, 'deadBugBasic', 'Jedna noga → przeciwna ręka i noga, bez podparcia stóp.'),
('deadBugBasic', NULL, 'bearPlankQuadrupedHover', 'Ta sama kontrola lędźwi, ale w podporze.'),
('quadrupedSingleLegExtension', NULL, 'birdDog', 'Sama noga → noga z przeciwną ręką.'),
('birdDog', NULL, 'bearPlankQuadrupedHover', 'Klęk podparty → kolana nad podłożem, większa praca brzucha i barków.'),
('bearPlankQuadrupedHover', NULL, 'plankHigh', 'Podpór na dłoniach z dłuższą dźwignią.'),
('plankForearm', NULL, 'frontPlankHipExtension', 'Ta sama deska na przedramionach z unoszeniem nogi.'),
('frontPlateIsometricHoldStanding', NULL, 'frontRackCarry', 'Ciężar z przodu: w miejscu → w marszu.'),
('woodChop', NULL, 'standingLandmineAntiRotation', 'Prowadzenie ciężaru po skosie z większym obciążeniem.'),
-- biodro
('quadrupedRockBack', NULL, 'hipHingeDowel', 'Cofanie bioder z neutralnymi lędźwiami: klęk → stanie.'),
('dumbbellRomanianDeadliftLight', NULL, 'singleLegDeadlift', 'Ten sam skłon w biodrze na jednej nodze, bez wzrostu obciążenia kręgosłupa.'),
('singleLegGluteBridge', NULL, 'barbellHipThrust', 'Ten sam wyprost biodra z ciężarem zewnętrznym.'),
-- kolano
('quadSetTowelRoll', NULL, 'straightLegRaiseSupine', 'Napięcie czworogłowego → unoszenie prostej nogi.'),
('shortArcQuadBolster', NULL, 'seatedLongArcQuadBandRestricted', 'Wyprost kolana: krótki zakres → dłuższy zakres z gumą.'),
('straightLegRaiseSupine', NULL, 'seatedStraightLegRaiseHold', 'Unoszenie prostej nogi: leżenie → siad.'),
('wallSitIsometric', NULL, 'spanishSquatIsometric', 'Izometria czworogłowego bez oparcia o ścianę, z gumą.'),
('splitSquatIsometricHold', NULL, 'splitSquatBodyweight', 'Ta sama pozycja: utrzymanie → ruch.'),
('splitSquatBodyweight', NULL, 'bodyweightReverseLunge', 'Stopy w miejscu → wykrok z krokiem w tył.'),
('petersonStepUp', NULL, 'forwardStepDownEccentric', 'Wejście z akcentem na czworogłowy → kontrolowane schodzenie.'),
('singleLegSitToStand', NULL, 'singleLegSquatToChair', 'Z odpoczynkiem na krześle → tylko dotknięcie siedziska.'),
-- równowaga
('singleLegBalanceFirmSurfaceEyesClosed', NULL, 'wobbleBoardSingleLegBalance', 'Podłoże stabilne → niestabilne.'),
-- łopatka i odcinek piersiowy
('proneScapularRetraction', NULL, 'proneHorizontalAbductionExternalRotation', 'Ręce wzdłuż tułowia → na boki (dłuższa dźwignia).'),
('proneHorizontalAbductionExternalRotation', NULL, 'proneLowerTrapeziusYRaise', 'Ręce na boki → nad głowę (najdłuższa dźwignia).'),
('quadrupedThoracicRotationHandBehindHead', NULL, 'lumbarLockedQuadrupedThoracicRotation', 'Ta sama rotacja z zablokowanym odcinkiem lędźwiowym.'),
-- kondycja
('seatedOverheadReachPull', NULL, 'seatedBoxingPunches', 'Praca rąk w siadzie, intensywność 2 → 3.'),
('standingBackwardStepTap', NULL, 'standingLowImpactSkaterStep', 'Dotknięcie stopą z tyłu → to samo z krokiem w bok.');

-- Czy baza jest taka jak w zrzucie?
DO $$
DECLARE
    roznice text;
BEGIN
    SELECT string_agg(p.id || ' (jest: ' || CASE WHEN e.id IS NULL THEN 'brak ćwiczenia' ELSE COALESCE(e.next_progression_id, 'puste') END || ')', ', ' ORDER BY p.id)
    INTO roznice
    FROM progresje_e p LEFT JOIN exercises e ON e.id = p.id
    WHERE e.id IS NULL
       OR (e.next_progression_id IS DISTINCT FROM p.bylo AND e.next_progression_id IS DISTINCT FROM p.ma_byc);
    IF roznice IS NOT NULL THEN
        RAISE EXCEPTION 'Baza zmieniła się od zrzutu, nic nie zapisano: %', roznice;
    END IF;
END $$;

UPDATE exercises e SET next_progression_id = p.ma_byc, updated_at = now()
FROM progresje_e p
WHERE e.id = p.id AND e.next_progression_id IS DISTINCT FROM p.ma_byc;

-- Kontrola całej tabeli. Błąd w tym bloku wycofuje cały skrypt.
DO $$
DECLARE
    wady text;
BEGIN
    WITH RECURSIVE sciezka(start, id, kroki) AS (
        SELECT id, next_progression_id, 1 FROM exercises WHERE next_progression_id IS NOT NULL
        UNION ALL
        SELECT s.start, e.next_progression_id, s.kroki + 1
        FROM sciezka s JOIN exercises e ON e.id = s.id
        WHERE e.next_progression_id IS NOT NULL AND s.id <> s.start AND s.kroki < 50
    )
    SELECT string_agg(w.id || ' (' || w.wada || ')', ', ' ORDER BY w.id) INTO wady
    FROM (
        SELECT e.id, 'następne ćwiczenie nie istnieje' AS wada
        FROM exercises e LEFT JOIN exercises n ON n.id = e.next_progression_id
        WHERE e.next_progression_id IS NOT NULL AND n.id IS NULL
        UNION ALL
        SELECT e.id, 'poziom ' || e.difficulty_level || ' → ' || n.difficulty_level
        FROM exercises e JOIN exercises n ON n.id = e.next_progression_id
        WHERE n.difficulty_level - e.difficulty_level NOT BETWEEN 0 AND 1
        UNION ALL
        SELECT e.id, 'skok z małego na duże obciążenie'
        FROM exercises e JOIN exercises n ON n.id = e.next_progression_id
        WHERE (e.spine_load_level = 'low' AND n.spine_load_level = 'high')
           OR (e.knee_load_level = 'low' AND n.knee_load_level = 'high')
           OR (e.shoulder_load_level = 'low' AND n.shoulder_load_level = 'high')
        UNION ALL
        SELECT DISTINCT start, 'pętla' FROM sciezka WHERE id = start
    ) w;
    IF wady IS NOT NULL THEN
        RAISE EXCEPTION 'Kontrola nie przeszła, nic nie zapisano. Wady: %', wady;
    END IF;
END $$;

COMMIT;

-- CZĘŚĆ 4. OPCJONALNA. Zamiany zapisane wcześniej w planie według starych powiązań.
-- Skrypt ich nie rusza, więc dawna zamiana (np. rozciąganie → Warrior I) działa dalej, dopóki się jej nie usunie.
-- Najpierw sprawdź listę:
--   SELECT o.* FROM user_plan_overrides o
--   WHERE (o.adjustment_type = 'evolution'  AND NOT EXISTS (SELECT 1 FROM exercises e WHERE e.id = o.original_exercise_id AND e.next_progression_id = o.replacement_exercise_id))
--      OR (o.adjustment_type = 'devolution' AND NOT EXISTS (SELECT 1 FROM exercises e WHERE e.id = o.replacement_exercise_id AND e.next_progression_id = o.original_exercise_id));
-- Potem, jeżeli te zamiany mają zniknąć, uruchom to samo polecenie z „DELETE FROM user_plan_overrides o” zamiast „SELECT o.* FROM user_plan_overrides o”.

-- Podgląd zmian: 47 wierszy.
SELECT e.id, e.difficulty_level AS poziom, k.next_progression_id AS progresja_przed, e.next_progression_id AS progresja_po, n.difficulty_level AS poziom_nastepnego
FROM exercises e JOIN exercises_kopia_przed_e k USING (id) LEFT JOIN exercises n ON n.id = e.next_progression_id
WHERE e.next_progression_id IS DISTINCT FROM k.next_progression_id
ORDER BY e.category_id, e.id;
