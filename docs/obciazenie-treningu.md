# Obciążenie treningu

Wzór: `shared/training-load-core.js`. Korzystają z niego ekran (`training/trainingLoad.js`) i generator planu przy dniach lekkich i mocnych (`generate-plan/day-intensity.js`). Nie wpływa na zabezpieczenia.

**Obciążenie = suma po seriach: minuty pracy × wysiłek ćwiczenia (1–10).** Seria na każdą stronę liczy się osobno, tak jak w przebiegu treningu.

| Atrybut | Wpływ na wysiłek |
|---|---|
| Poziom trudności 1–5 | 2, 4, 6, 8, 9 |
| Intensywność metaboliczna | +1 za każdy poziom powyżej 1 |
| Obciążenie kręgosłupa, kolan, barków, skoczność | +0,75 średnie, +1,5 wysokie (każde osobno) |
| Mobilność i rozciąganie | × 0,6 |
| Oddech i relaks | zawsze 1 |
| Własna ocena trudności | „za trudne” +1, „za łatwe” −1 |

Wynik jest porównywany z medianą treningów z ostatnich 28 dni (bez Bio-Protokołów, co najmniej 3): do ±12% „Typowe”, dalej „Mniejsze” lub „Większe”. Pasek w połowie to typowy trening. Bez porównania widać same punkty.

**Wagi i próg 12% są umowne**, nie pochodzą z badań ani od fizjoterapeuty. Baza nie zna użytego ciężaru, więc hantle 2 kg i 10 kg liczą się tak samo.

## Dni lekkie i mocne

Generator układa 10 wersji zwykłego dnia i bierze medianę ich obciążenia jako punkt odniesienia. Potem dla każdego dnia układa 10 wersji i wybiera najbliższą celu: **78%** w dniu lekkim, **122%** w mocnym, 100% w pozostałych. Czas się nie zmienia, zmieniają się ćwiczenia i serie. Każda wersja przechodzi te same reguły bezpieczeństwa.

- Dopisek „(Lekki)” lub „(Mocny)” pojawia się tylko przy różnicy co najmniej 12%.
- Mocnych dni nie ma przy silnym lub nasilonym bólu, w rehabilitacji, w tygodniu regeneracji i przy nagromadzonym zmęczeniu.

Cele 78% i 122% też są umowne. Ekran porównuje trening z historią, a generator z punktem odniesienia planu, więc po zmianie ustawień etykiety mogą się przez jakiś czas różnić.
