-- Tylko odczyt, niczego nie zmienia. Zapytania uruchamiać po kolei w Neon → SQL Editor.

-- 1. Czy eksport użyty w audycie był pełny? Miał 200 ćwiczeń, ostatnie alfabetycznie: supineAbdominalBracing.
SELECT count(*) AS cwiczen_w_bazie,
       count(*) FILTER (WHERE id COLLATE "C" > 'supineAbdominalBracing') AS poza_eksportem
FROM exercises;

-- 2. Pełny eksport w jednej komórce, bez animacji.
SELECT jsonb_agg(to_jsonb(e) - 'animation_svg' ORDER BY e.id) AS cwiczenia FROM exercises e;
