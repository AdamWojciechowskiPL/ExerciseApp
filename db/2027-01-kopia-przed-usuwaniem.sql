-- Kopia wszystkiego, co kasuje trwałe usunięcie ćwiczenia w Atlasie. Sama tabela exercises nie wystarcza.
-- Uruchomić w Neon → SQL Editor przed wdrożeniem i przed każdym usuwaniem. Niczego nie zmienia w danych aplikacji.
-- Każde uruchomienie tworzy osobny schemat kopia_RRRRMMDD_GGMMSS. Przywracanie: db/2027-01-przywrocenie-cwiczenia.sql
-- Kopia zawiera dane użytkowników i nie obejmuje jej usunięcie konta, więc niepotrzebną trzeba skasować: DROP SCHEMA kopia_... CASCADE;
BEGIN;
-- Jeden moment w czasie dla wszystkich tabel, także gdy ktoś w tej chwili zapisuje trening.
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;

DO $$
DECLARE
    kopia text := 'kopia_' || to_char(clock_timestamp(), 'YYYYMMDD_HH24MISS');
    tabela text;
BEGIN
    IF current_setting('transaction_isolation') <> 'repeatable read' THEN
        RAISE EXCEPTION 'Kopia nie byłaby spójna. Uruchom cały plik naraz, razem z BEGIN i SET TRANSACTION.';
    END IF;

    EXECUTE format('CREATE SCHEMA %I', kopia);
    FOREACH tabela IN ARRAY ARRAY[
        'exercises', 'user_exercise_limit_events', 'user_exercise_preferences', 'user_exercise_stats',
        'user_plan_overrides', 'user_exercise_blacklist', 'day_exercises'
    ] LOOP
        IF to_regclass('public.' || tabela) IS NOT NULL THEN
            EXECUTE format('CREATE TABLE %I.%I AS TABLE public.%I', kopia, tabela, tabela);
        END IF;
    END LOOP;
END $$;

COMMIT;

-- Kontrola: lista tabel w kopiach. Najnowsza kopia jest na górze i powinna zawierać exercises.
SELECT table_schema AS kopia, string_agg(table_name, ', ' ORDER BY table_name) AS tabele
FROM information_schema.tables
WHERE table_schema LIKE 'kopia\_2%'
GROUP BY table_schema
ORDER BY table_schema DESC;
