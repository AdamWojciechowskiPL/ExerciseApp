-- Przywraca jedno usunięte ćwiczenie z kopii zrobionej skryptem db/2027-01-kopia-przed-usuwaniem.sql:
-- ćwiczenie, limity, oceny, statystyki, zamiany, czarną listę, stare szablony dni i rozpięte progresje.
-- Przed uruchomieniem wpisz nazwę kopii i id ćwiczenia. Błąd cofa całość. Istniejących wierszy nie nadpisuje.
-- Ułożonego planu nie zmienia: po przywróceniu wygeneruj go ponownie.
DO $$
DECLARE
    kopia text := 'kopia_RRRRMMDD_GGMMSS';
    cwiczenie text := 'idCwiczenia';
    warunek record;
    wstawione integer;
BEGIN
    IF EXISTS (SELECT 1 FROM public.exercises WHERE id = cwiczenie) THEN
        RAISE EXCEPTION 'Ćwiczenie % jest w bazie, nie ma czego przywracać.', cwiczenie;
    END IF;

    EXECUTE format('INSERT INTO public.exercises SELECT * FROM %I.exercises WHERE id = $1', kopia) USING cwiczenie;
    GET DIAGNOSTICS wstawione = ROW_COUNT;
    IF wstawione = 0 THEN RAISE EXCEPTION 'W kopii % nie ma ćwiczenia %.', kopia, cwiczenie; END IF;

    FOR warunek IN SELECT * FROM (VALUES
        ('user_exercise_limit_events', 'exercise_id = $1'),
        ('user_exercise_preferences', 'exercise_id = $1'),
        ('user_exercise_stats', 'exercise_id = $1'),
        ('user_plan_overrides', 'original_exercise_id = $1 OR replacement_exercise_id = $1'),
        ('user_exercise_blacklist', 'exercise_id = $1'),
        ('day_exercises', 'exercise_id = $1')
    ) AS w(tabela, filtr) LOOP
        IF to_regclass(format('%I.%I', kopia, warunek.tabela)) IS NOT NULL THEN
            EXECUTE format('INSERT INTO public.%1$I SELECT * FROM %2$I.%1$I WHERE %3$s ON CONFLICT DO NOTHING', warunek.tabela, kopia, warunek.filtr) USING cwiczenie;
            GET DIAGNOSTICS wstawione = ROW_COUNT;
            RAISE NOTICE '%: %', warunek.tabela, wstawione;
        END IF;
    END LOOP;

    -- Tylko progresje i zamienniki, których od usunięcia nikt nie ustawił na nowo.
    EXECUTE format('UPDATE public.exercises e SET next_progression_id = $1, updated_at = now()
        FROM %I.exercises k WHERE k.id = e.id AND k.next_progression_id = $1 AND e.next_progression_id IS NULL', kopia) USING cwiczenie;
    EXECUTE format('UPDATE public.user_exercise_blacklist b SET preferred_replacement_id = $1
        FROM %I.user_exercise_blacklist k WHERE k.user_id = b.user_id AND k.exercise_id = b.exercise_id
        AND k.preferred_replacement_id = $1 AND b.preferred_replacement_id IS NULL', kopia) USING cwiczenie;
END $$;
