# Dobór ćwiczeń do sesji

Kod: `netlify/functions/generate-plan/session-structure.js` (układ sesji) i `engine.js` (punktacja, serie, czas).

**Status: progi liczbowe nie są zatwierdzone przez fizjoterapeutę.** Filtry bezpieczeństwa działają wcześniej i ten moduł ich nie zmienia: wybiera tylko spośród ćwiczeń, które one dopuściły.

## Zasady

| Zasada | Wartość | Podstawa |
|---|---|---|
| Każda część główna ma ćwiczenie na tułów i na nogi/biodra, a przy bólu także na bolący obszar. Gdy miejsc jest mniej, obszar bólu zostaje, reszta zmienia się co sesję. | min. po 1 | ostrożność |
| Znane ćwiczenia wracają, dopóki nie były za trudne ani nielubiane i nie bolały | 2–21 dni od ostatniego wykonania | badanie [1], częściowo; długość okna: ostrożność |
| Nowość: jedno miejsce w sesji; żadnego przy silnym lub nasilonym bólu, w regeneracji i rehabilitacji | maks. 1 | badanie [1, 2]; liczba: ostrożność |
| Ćwiczenie ustępuje innym, gdy robi się monotonne | 8 sesji w 30 dniach | ostrożność |
| Ćwiczenie oznaczone „Bolało” nie wraca, także w protokołach i ręcznej wymianie; potem ma o serię mniej, a po ponownym bólu zastępuje je łatwiejszy wariant | 7 dni | ostrożność |
| Wymagające ćwiczenie (poziom 3+ albo duże obciążenie) rzadko dzień po dniu | waga x0,2 | ostrożność |
| Ślizgi nerwów nogi tylko przy rwie albo przy bólu pleców z promieniowaniem, drętwieniem lub pieczeniem; przy rwie tylko nerw kulszowy | 0 bez wskazania | ostrożność; przegląd [3] dotyczy dolegliwości z udziałem nerwów |
| Ćwiczenia szyi, stawu skokowego i końcowego wyprostu kolana bez dolegliwości w tym miejscu | waga x0,25 | ostrożność |
| Bez bólu mobilizacja rzadko w części głównej | waga x0,3 | ostrożność |
| Rozgrzewka: mobilizacja, oddech, na końcu lekka aktywacja. Wyciszenie: mobilizacja, na końcu oddech lub relaks. | – | ostrożność |
| Od najtrudniejszego do najlżejszego, lubiane na koniec, kondycja zawsze ostatnia | – | badanie [4]; miejsce lubianego: ostrożność |
| „Lubię” / „nie lubię” | x1,15 za jedno, maks. x1,5 / x0,6 za jedno, min. x0,2 | ostrożność |
| Brakujący czas sesji: najpierw serie, potem kolejne ćwiczenie | maks. 4 serie (faza siły 5, mobilizacja i ćwiczenia na stronę 3) | ostrożność |
| Sesja za długa: najpierw serie (do 2, przy ćwiczeniach na stronę do 2 na każdą), potem powtórzenia lub czas, na końcu ostatnie serie i ćwiczenia | – | ostrożność |
| Trening mocny/lekki liczony po treningach w fazie, nie po dniach od wygenerowania planu | – | naprawa błędu |
| Dzień lekki i mocny różnią się doborem ćwiczeń, nie tylko liczbą serii; bez mocnych dni przy silnym lub nasilonym bólu, w rehabilitacji i regeneracji | 78% / 122% zwykłego obciążenia | ostrożność; opis: `obciazenie-treningu.md` |

„Ostrożność” oznacza decyzję autora bez bezpośredniego dowodu.

## Źródła

Czytano wyniki wyszukiwania i abstrakty, nie pełne teksty.

1. Kassiano i in. 2022, przegląd: planowa zmiana ćwiczeń może pomagać, nadmierna i przypadkowa może szkodzić przyrostom. https://pubmed.ncbi.nlm.nih.gov/35438660/ Późniejsza próba tej samej grupy nie wykazała istotnej różnicy między stałym a zmiennym zestawem.
2. Baz-Valle i in. 2019, 21 wytrenowanych mężczyzn, 8 tygodni: ćwiczenia losowane co sesję podniosły motywację, a przyrosty były podobne. https://pubmed.ncbi.nlm.nih.gov/31881066/ To dowód **za** różnorodnością, dlatego jedno miejsce na nowość zostaje. Badani byli zdrowi, więc wniosek dla osoby z bólem jest niepewny.
3. Basson i in. 2017, przegląd neuromobilizacji. https://pubmed.ncbi.nlm.nih.gov/28704626/ Pokazuje też korzyść w przewlekłym bólu pleców, więc wykluczenie ślizgów bez objawów nerwowych jest wyborem ostrożnym, nie wynikiem badania.
4. Zenko, Ekkekakis, Ariely 2016, 46 osób na rowerze: malejąca intensywność daje lepsze wspomnienie wysiłku. https://scholars.duke.edu/publication/1150338

## Oznaczenia w aplikacji

Pole `selectionReason`: `familiar` (Kontynuacja), `new` (Nowe), `progression` (Trudniejszy wariant), `easier_variant` (Łatwiejszy wariant). Bez historii treningów pola nie ma.
