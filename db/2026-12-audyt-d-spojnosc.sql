-- Audyt medyczny 12.2026, skrypt D: sprzeczności po zmianach w bazie z 25.12.2026, godz. 12:06 UTC.
-- Można uruchomić od razu (Neon → SQL Editor → wklej cały plik). Wymaga skryptu C.
--
-- Zmienia siedem ćwiczeń. Niczego nie usuwa. Kopia tabeli: exercises_kopia_przed_d.
-- Całość jest jedną transakcją. Błąd kontroli na końcu wycofuje wszystkie zmiany.
--
-- Cofnięcie zmian:
--   UPDATE exercises e SET (description, is_unilateral, max_recommended_reps) = (k.description, k.is_unilateral, k.max_recommended_reps)
--   FROM exercises_kopia_przed_d k WHERE k.id = e.id;

BEGIN;

CREATE TABLE IF NOT EXISTS exercises_kopia_przed_d AS TABLE exercises;

-- 1. Ruch z natury naprzemienny. „10 na stronę” kazało aplikacji prowadzić osobno lewą i prawą nogę,
--    choć opis mówi o ruchu na zmianę. Łączna liczba powtórzeń zostaje: 20.
UPDATE exercises SET is_unilateral = false, max_recommended_reps = 20, updated_at = now()
WHERE id IN ('supineAlternatingKneeToChest', 'supineMarchingCore') AND is_unilateral AND max_recommended_reps = 10;

-- 2. Ruch jedną nogą, dawka na stronę: zbędne zdanie dopisane skryptem C.
UPDATE exercises SET description = replace(description, ' Wykonuj powtórzenia naprzemiennie, raz jedną, raz drugą nogą.', ''), updated_at = now()
WHERE id IN ('supineBentKneeFallout', 'supineHeelSlides') AND is_unilateral;

-- 3. Ostrzeżenia, które zniknęły przy skracaniu opisów.
UPDATE exercises e SET description = e.description || o.ostrzezenie, updated_at = now()
FROM (VALUES
    ('supineResistedHipExtension', ' Przerwij także wtedy, gdy narasta ból pleców.'),
    ('weightBearingMWMTalocruralDorsiflexion', ' Przerwij, jeżeli pojawi się ostry ból albo narasta uczucie zakleszczania z przodu kostki.'),
    ('wobbleBoardSingleLegBalance', ' Nie ćwicz, jeżeli grozi Ci upadek.')
) AS o(id, ostrzezenie)
WHERE e.id = o.id AND strpos(e.description, o.ostrzezenie) = 0;

DO $$
DECLARE
    wady text;
BEGIN
    SELECT string_agg(id, ', ' ORDER BY id) INTO wady FROM exercises
    WHERE (id IN ('supineAlternatingKneeToChest', 'supineMarchingCore') AND (is_unilateral OR max_recommended_reps IS DISTINCT FROM 20))
       OR (id IN ('supineBentKneeFallout', 'supineHeelSlides') AND is_unilateral AND description LIKE '%naprzemiennie%')
       OR (id IN ('supineResistedHipExtension', 'weightBearingMWMTalocruralDorsiflexion', 'wobbleBoardSingleLegBalance')
           AND description NOT LIKE '%narasta ból pleców%' AND description NOT LIKE '%zakleszczania%' AND description NOT LIKE '%grozi Ci upadek%');
    IF wady IS NOT NULL THEN
        RAISE EXCEPTION 'Kontrola nie przeszła, nic nie zapisano. Ćwiczenia: %', wady;
    END IF;
END $$;

COMMIT;

-- Podgląd zmian: siedem wierszy.
SELECT e.id, k.is_unilateral AS na_strone_przed, e.is_unilateral AS na_strone_po,
       k.max_recommended_reps AS powtorzenia_przed, e.max_recommended_reps AS powtorzenia_po, e.description AS opis_po
FROM exercises e JOIN exercises_kopia_przed_d k USING (id)
WHERE to_jsonb(e) - 'updated_at' IS DISTINCT FROM to_jsonb(k) - 'updated_at'
ORDER BY e.id;
