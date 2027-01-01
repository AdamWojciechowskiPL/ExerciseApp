-- Limity dawki ćwiczeń (wersja 6.0.0), skrypt A. Opis: docs/plan-limity-dawki.md
-- Uruchomić w Neon → SQL Editor PRZED wdrożeniem. Niczego nie usuwa, można uruchamiać wielokrotnie.
BEGIN;

CREATE TABLE IF NOT EXISTS user_exercise_limit_events (
    event_id    bigserial PRIMARY KEY,
    user_id     varchar(255) NOT NULL,
    exercise_id varchar(255) NOT NULL,
    session_id  text,                    -- puste przy zmianach z katalogu
    kind        text NOT NULL CHECK (kind IN ('hard', 'easy', 'success', 'raise', 'raise_declined', 'promotion_declined', 'manual', 'clear', 'clear_ceiling', 'clear_floor')),
    unit        text CHECK (unit IN ('sec', 'reps')),
    sets        integer,                 -- serie na jedną stronę
    set_value   integer,                 -- jedna seria
    total_value integer,                 -- wszystkie serie razem
    phase       text,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_exercise_limit_events_lookup
    ON user_exercise_limit_events (user_id, exercise_id, created_at);

COMMIT;

-- Kontrola: powinno zwrócić 0 i żadnego błędu.
SELECT count(*) AS zdarzenia FROM user_exercise_limit_events;
