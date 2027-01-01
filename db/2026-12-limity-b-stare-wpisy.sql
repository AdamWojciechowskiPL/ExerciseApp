-- Limity dawki ćwiczeń (wersja 6.0.0), skrypt B. Opis: docs/plan-limity-dawki.md, punkt 6
-- Uruchomić w Neon → SQL Editor PO wdrożeniu wersji 6.0.0, raz. Wymaga skryptu A.
-- Po nim wygenerować w aplikacji plan od nowa. To skasuje ręczne zmiany w planie.
--
-- 1. Kopia zmienianych tabel (kopia_limity_*).
-- 2. Usuwa stare redukcje serii (micro_dose). Zastąpiły je limity.
-- 3. Cofa zamianę planka (plankForearm) na łatwiejszy wariant i jego ocenę trudności.
-- 4. Zakłada plankowi limit z czasów ostatniego treningu, w którym był „za trudny”.
-- Inne zamiany ćwiczeń zostają.
BEGIN;

-- Drugie uruchomienie zatrzyma się tutaj, więc nie nadpisze kopii.
CREATE TABLE kopia_limity_overrides   AS SELECT * FROM user_plan_overrides;
CREATE TABLE kopia_limity_preferences AS SELECT * FROM user_exercise_preferences;
-- Numery limitów dodanych przez ten skrypt, żeby cofnięcie nie ruszyło nowszych ocen.
CREATE TABLE kopia_limity_zdarzenia (event_id bigint PRIMARY KEY);

DELETE FROM user_plan_overrides WHERE adjustment_type = 'micro_dose';
DELETE FROM user_plan_overrides WHERE original_exercise_id = 'plankForearm' AND adjustment_type = 'devolution';
UPDATE user_exercise_preferences SET difficulty_rating = 0 WHERE exercise_id = 'plankForearm' AND difficulty_rating = 1;

WITH serie AS (
    SELECT s.user_id, s.session_id, s.completed_at,
           (regexp_match(l->>'reps_or_time', '^\s*(\d{1,5})\s*s'))[1]::int AS plan,
           -- Stare treningi mają czas zapisany też jako „-” albo wcale; to brak pomiaru.
           CASE WHEN l->>'duration' ~ '^\d{1,6}(\.\d+)?$' THEN round((l->>'duration')::numeric)::int ELSE 0 END AS czas,
           (l->>'difficultyDeviation' = 'hard' OR (l->>'rating' = 'hard' AND l->>'inferred' IS DISTINCT FROM 'true')) AS za_trudne
    FROM training_sessions s
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.session_data->'sessionLog') = 'array' THEN s.session_data->'sessionLog' ELSE '[]' END) AS l
    WHERE l->>'exerciseId' = 'plankForearm' AND l->>'status' = 'completed'
), wykonane AS (
    -- Czas poniżej 5 s to przypadkowe kliknięcie; wtedy liczy się dawka z planu.
    SELECT user_id, session_id, completed_at, plan, za_trudne,
           CASE WHEN czas >= 5 THEN LEAST(czas, plan) ELSE plan END AS sekundy
    FROM serie WHERE plan IS NOT NULL
), treningi AS (
    SELECT user_id, session_id, completed_at, count(*) AS serie, max(sekundy) AS najdluzsza, max(plan) AS plan, sum(sekundy) AS suma
    FROM wykonane GROUP BY user_id, session_id, completed_at HAVING bool_or(za_trudne)
), ostatni AS (
    SELECT DISTINCT ON (user_id) * FROM treningi ORDER BY user_id, completed_at DESC
), dodane AS (
INSERT INTO user_exercise_limit_events (user_id, exercise_id, session_id, kind, unit, sets, set_value, total_value, created_at)
SELECT user_id, 'plankForearm', session_id::text, 'hard', 'sec', serie,
       GREATEST(10, CASE WHEN najdluzsza < plan THEN najdluzsza / 5 * 5 ELSE najdluzsza END),
       GREATEST(10, floor(suma * 0.9 / 5) * 5),
       completed_at
FROM ostatni o
-- Trening zapisany już w wersji 6.0.0 ma swoje zdarzenie.
WHERE NOT EXISTS (SELECT 1 FROM user_exercise_limit_events e WHERE e.user_id = o.user_id AND e.exercise_id = 'plankForearm' AND e.kind IN ('hard', 'manual', 'clear'))
RETURNING event_id
)
INSERT INTO kopia_limity_zdarzenia SELECT event_id FROM dodane;

COMMIT;

-- Kontrola: limit planka (przy 60, 60 i 40 s: seria 60, suma 140) i zamiany, które zostały.
SELECT sets AS serie, set_value AS limit_serii, total_value AS limit_sumy, created_at FROM user_exercise_limit_events WHERE exercise_id = 'plankForearm';
SELECT original_exercise_id, replacement_exercise_id, adjustment_type FROM user_plan_overrides;

-- Cofnięcie skryptu (w razie potrzeby odkomentować i uruchomić).
-- Przywraca tylko to, co skrypt usunął, i usuwa tylko to, co dodał. Zamiany i oceny zapisane później zostają.
-- BEGIN;
-- INSERT INTO user_plan_overrides
--     SELECT k.* FROM kopia_limity_overrides k
--     WHERE (k.adjustment_type = 'micro_dose' OR (k.original_exercise_id = 'plankForearm' AND k.adjustment_type = 'devolution'))
--       AND NOT EXISTS (SELECT 1 FROM user_plan_overrides o WHERE o.user_id = k.user_id AND o.original_exercise_id = k.original_exercise_id);
-- UPDATE user_exercise_preferences p SET difficulty_rating = k.difficulty_rating
--     FROM kopia_limity_preferences k
--     WHERE k.user_id = p.user_id AND k.exercise_id = p.exercise_id AND p.exercise_id = 'plankForearm'
--       AND k.difficulty_rating = 1 AND p.difficulty_rating = 0 AND p.updated_at IS NOT DISTINCT FROM k.updated_at;
-- DELETE FROM user_exercise_limit_events WHERE event_id IN (SELECT event_id FROM kopia_limity_zdarzenia);
-- DROP TABLE kopia_limity_overrides, kopia_limity_preferences, kopia_limity_zdarzenia;
-- COMMIT;
