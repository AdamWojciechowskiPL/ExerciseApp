# Plan zmian: limity dawki ćwiczeń (wersja 6.0.0)

Status: zaakceptowany i wdrożony w kodzie (wersja 6.0.0). Skrypty bazy uruchamia właściciel (punkt 6).

## 1. Cel

System pamięta konkretną dawkę ocenioną jako za trudna lub za łatwa i trzyma się jej w każdym kolejnym planie. Zamiana na łatwiejszy albo trudniejszy wariant następuje dopiero po zgodzie użytkownika.

## 2. Co jest dziś źle

1. Okno po treningu opisuje samą redukcję serii jako „lżejszy wariant”.
2. Redukcja serii nie wygasa, więc jedna stara ocena wystarcza do degradacji przy następnej.
3. Redukcja liczy się od dawki generatora w danym dniu, nie od tej, która się nie udała.
4. Sama ocena trudności nie zmienia wygenerowanego planu. Po treningu plan przelicza się tylko z powodu bólu (`ui/screens/summary.js:369`).
5. Na sesję wpis o redukcji lub zamianie dostaje tylko jedno ćwiczenie. Pozostałe „za trudne” działają tylko przez historię: o serię mniej przy następnym generowaniu, dopóki to ostatni wynik ćwiczenia.
6. Przełącznik „Za łatwe / Idealnie / Za trudne” w katalogu **nie jest w ogóle zapisywany**: serwer ignoruje tę akcję (`update-preference.js`) i nie zwalnia przy tym połączenia z bazą.
7. Ocena „za trudne” trwale odbiera ćwiczeniu pierwszeństwo w doborze, dopóki nie zastąpi jej „za łatwe”.
8. Ćwiczenie można dodać do czarnej listy tylko przy jego wymianie. W podsumowaniu i w katalogu nie ma takiej możliwości (katalog pozwala jedynie usunąć z listy).

## 3. Reguły

### 3.1. Dwa limity

Dla każdego ćwiczenia: **seria** (sekundy albo powtórzenia w jednej serii) i **suma** (we wszystkich seriach). Ćwiczenia na stronę liczone są na jedną stronę.

### 3.2. Sufit po ocenie „za trudne”

| Rodzaj | Seria | Suma |
|---|---|---|
| Na czas | najdłuższa zmierzona seria, nie więcej niż plan | 90% zmierzonej sumy, w dół do 5 s |
| Powtórzenia | dawka z planu | 90% (powtórzenia × wykonane serie), w dół |

- Liczą się tylko serie wykonane. Czas poniżej 5 s uznaję za niezmierzony i biorę dawkę z planu.
- Na stronę: liczy się słabsza strona.
- Gdy ćwiczenie było w sesji dwa razy z różną dawką, liczy się cięższe wystąpienie.
- Nowy sufit nie może być wyższy od obowiązującego.
- Minimum serii i sumy: 10 s lub 3 powtórzenia.
- Tylko ocena jawna. Czas wykonania i domysły aplikacji limitów nie tworzą.

### 3.3. Dolna granica po ocenie „za łatwe”

- Seria i suma równe dawce ocenionej jako łatwa. Gdy zmierzony czas nie sięga 90% planu, liczy się dawka wykonana (średnia seria), a nie zaplanowana.
- Działa tylko w fazie treningowej, w której padła ocena, w dni zwykłe i mocne. Dni lekkie (fala poniżej 0,9) pozostają lekkie.
- Nie działa w odciążeniu, w rehabilitacji, przy bólu (status żółty lub czerwony) ani przy ograniczeniach zdrowotnych.
- Wygasa, gdy ćwiczenia nie było w treningach przez 30 dni.
- Nie może przekroczyć maksimum ćwiczenia z bazy (bez niego: 25 powtórzeń) ani podnieść liczby serii ponad 5.
- Ustępuje czasowi treningu dopiero wtedy, gdy nie ma już z czego skracać innych ćwiczeń.
- Gdy nowy sufit spada poniżej dolnej granicy, granica znika. Wygrywa nowsza ocena.
- Każda ocena „za łatwe” sprawdza też sufit i w razie potrzeby podnosi go o krok według 3.5, od razu i bez pytania.

Sufit obowiązuje zawsze: w każdej fazie, każdego dnia i w każdej części treningu.

### 3.4. Dopasowanie dawki

Wejście: `n` serii po `s`. Limity: seria `S`, suma `T`.

1. `s1 = min(s, S)`. Gdy `n × s1 ≤ T`, koniec.
2. `s2 = T / n`, w dół do kroku (5 s, 1 powtórzenie).
3. Gdy `s2 ≥ min(s1, 75% S)`, wynik to `n × s2`.
4. W przeciwnym razie `n = n − 1` i wracamy do punktu 1. Przy jednej serii wynik to `min(s, S, T)`.

Przy `S = 60`, `T = 140`: 3×60 → 3×45, 3×90 → 3×45, 4×60 → 3×45, 2×90 → 2×60, 2×45 bez zmian. (Plank na przedramionach ma dziś w bazie maksimum 60 s, więc 90 s to tylko przykład.)

Dolna granica: najpierw wydłużenie serii do jej wartości, potem dodawanie serii (najwyżej do 5), aż suma się zgadza. Sufit stosowany jest na końcu i ma pierwszeństwo.

### 3.5. Podniesienie sufitu

**Krok w górę** od dawki `n × s`:

- suma = największa z wartości: obecna; 110% z `n × s` w górę do kroku; `n × (s + krok)`. Przy serii do 15 s lub 3 powtórzeń także `(n + 1) × s`,
- seria = większa z wartości: obecna; `s + krok`.

Poprzednia wersja reguły była wadliwa. W symulacji 170 dawek „za łatwe” w 94 przypadkach nie ruszało sufitu, a w 12 podniesienie nie zwiększało dawki. Po poprawce oba liczniki wynoszą 0 i żadna dawka nie przekracza sufitu.

**Pytanie po 2 udanych treningach.** Udany trening: wszystkie zaplanowane serie wykonane, zmierzony czas sięga co najmniej 90% zaplanowanej sumy (0 s też jest pomiarem; powtórzeń nie mierzymy), sufit faktycznie przyciął dawkę albo suma sięga 90% sufitu, bez „za trudne” i bez bólu powyżej 5/10. Odmowa zeruje licznik. Plank wraca wtedy 3×45 → 3×50 → 3×55 → 3×60 po 6 takich treningach.

Sufit, który przestaje cokolwiek ograniczać (sięga maksimum z bazy i 5 serii), znika.

### 3.6. Degradacja i awans

- **Degradacja:** pytanie, gdy dawka mieszcząca się w suficie znów dostała „za trudne”. „Zostaję” obniża sufit według 3.2. Następna taka ocena wywołuje pytanie ponownie.
- **Awans:** pytanie po dwóch ocenach „za łatwe” z rzędu, przy zielonym statusie bólu.
- Brak odpowiedzi oznacza „zostaję”.
- Odpowiedź wskazuje trening i jednostkę z pytania. Gdy po nim doszła nowsza ocena, ręczna zmiana limitu albo wcześniejsza odpowiedź, serwer ją odrzuca (409).
- Aplikacja nie pyta, gdy zamiennika nie ma albo odpada przez sprzęt, reguły kliniczne, fazę lub czarną listę.
- Dawka zamiennika w obecnym planie: dawka starego ćwiczenia, przycięta do maksimum i limitów zamiennika (np. plank na kolanach ma w bazie maksimum 30 s).
- Gdy zamiennik jest już w danym dniu, stare ćwiczenie znika bez dublowania.
- Pytań może być kilka po jednym treningu, po jednym na ćwiczenie.
- Pytania padają przed ewentualnym przeliczeniem planu z powodu bólu, żeby nowy plan uwzględniał odpowiedzi.

### 3.7. Częstość ćwiczenia

Ocena trudności przestaje wpływać na dobór do planu, w obie strony. Dawki pilnują limity. Ocena zostaje tylko we wzorze obciążenia treningu. O częstości decydują „Częściej”, „Rzadziej” i czarna lista.

### 3.8. Ból: koniec znacznika „Bolało”

- Znacznik przy ćwiczeniu znika z podsumowania i z historii, a razem z nim 7 dni przerwy, lżejszy powrót i automatyczna zamiana na łatwiejszy wariant.
- W jego miejscu w podsumowaniu, także przy ćwiczeniu pominiętym, pojawia się czerwony przycisk „Nigdy” (czarna lista). W katalogu odpowiada mu „Nie pokazuj więcej”. Ćwiczenie znika wtedy również z obecnego planu, a w jego miejsce wchodzi dozwolony zamiennik, jeśli istnieje.
- Stare znaczniki zostają w zapisanych treningach, ale niczego już nie zmieniają.
- **Zostaje** pytanie o ból 0–10 po treningu i cała jego dotychczasowa reakcja: lżejszy plan, blokady, objawy alarmowe.
- **Skutek:** ćwiczenie, które bolało, może wrócić już w następnym treningu, jeśli nie trafi na czarną listę. „Za trudne” zmniejszy tylko jego dawkę.

Wpis `micro_dose` przestaje istnieć całkowicie.

## 4. Dane

Nowa tabela `user_exercise_limit_events`: użytkownik, ćwiczenie, sesja (może być pusta), rodzaj (`hard`, `easy`, `success`, `raise`, `raise_declined`, `promotion_declined`, `manual`, `clear`, `clear_ceiling`, `clear_floor`), jednostka, liczba serii, seria, suma, faza, data.

Obowiązujący limit wynika z odtworzenia zdarzeń po kolei. Dzięki temu usunięcie sesji albo zmiana oceny w historii cofa limit bez dodatkowych kopii. Zmiana oceny w starej sesji zachowuje jej datę, więc nie przebija nowszych ocen. Ponowne wysłanie tego samego treningu po błędzie sieci (ta sama godzina rozpoczęcia) niczego nie zapisuje ani nie nalicza drugi raz: serwer oddaje zapisany trening i aktualny stan. Oceny zmienione między próbami trzeba poprawić w Historii.

Dzień planu dostaje pole z rodzajem dnia (lekki, zwykły, mocny), a ćwiczenie informację, że sufit przyciął dawkę. Dziś rodzaj dnia jest tylko w tytule.

Limit w sekundach nie dotyczy dawki w powtórzeniach i odwrotnie. Ćwiczenia „MAX” i oddechowe nie mają limitów.

## 5. Zmiany w kodzie

| Obszar | Pliki | Zmiana |
|---|---|---|
| Wspólna logika | nowy `shared/dose-limits-core.js` | wyliczenie limitów ze zdarzeń i dopasowanie dawki, dla serwera i telefonu |
| Zapis treningu | `save-session/*` | zdarzenia dla wszystkich ocenionych ćwiczeń, poprawa planu, lista propozycji w odpowiedzi, wszystko w jednej transakcji |
| AMPS | `_amps-engine.js` | usunięcie `micro_dose` i `-1` serii za „trudne”; awans i degradacja tylko jako propozycja |
| Decyzje | nowy `adaptation-decision.js` | przyjęcie lub odmowa degradacji, awansu, podniesienia sufitu; serwer sprawdza zasadność |
| Generator | `generate-plan/repositories.js`, `engine.js` | limity stosowane po wszystkich mnożnikach; dopełnianie, skracanie i końcowa walidacja ich nie łamią; rodzaj dnia w planie |
| Dobór ćwiczeń | `generate-plan/session-structure.js`, `engine.js` | ocena trudności bez wpływu na dobór; usunięcie przerwy po „Bolało” |
| Znacznik „Bolało” | `_pain-monitoring.js`, `update-exercise-log.js`, `clinicalContext.js`, `historyStore.js`, `ui/historyInteractions.js`, `ui/templates.js`, `ui/screens/help.js`, `css/modules.css` | usunięcie |
| Czarna lista | `settingsStore.js`, `manage-blacklist.js`, podsumowanie, katalog | dodawanie bez wymiany ćwiczenia, usunięcie z obecnego planu |
| Poprawa planu | nowy moduł serwera | dni od dzisiaj: tylko dawka i podmiana danego ćwiczenia; nowe `id` planu, żeby telefon nie nadpisał go starą kopią |
| Historia | `update-exercise-log.js`, `delete-session.js` | przeliczenie zdarzeń i planu |
| Inne źródła dawki | `protocolGenerator.js`, `workoutMixer.js`, `ui/screens/training.js` | sufit przy protokołach, suwaku czasu i zamianie ćwiczenia |
| Podsumowanie | `ui/screens/summary.js`, `ui/modals.js` | pytania z dwoma przyciskami; informacja o nowym limicie; podmiana planu i czyszczenie dzisiejszej kopii |
| Katalog | `ui/screens/library.js`, `ui/modals.js`, nowy `exercise-limits.js`, `get-user-preferences.js` | znacznik „seria ≤ 60 s · suma ≤ 140 s”, filtr „Z limitem”, edycja i kasowanie, cofnięcie zamiany wariantu; przełącznik trudności i stare filtry znikają |
| Porządki | `update-preference.js`, `delete-user-data.js`, `service-worker.js`, `package.json`, `README.md`, `docs/dobor-cwiczen.md` | naprawa niezwalnianego połączenia, nowa tabela w usuwaniu konta, nowy plik w cache, wersja 6.0.0 |

Ręczna edycja dawki przez użytkownika nie jest przycinana. Suwak czasu nie podlega dolnej granicy.

## 6. Baza (uruchamiane ręcznie w Neon → SQL Editor)

1. **Skrypt A, przed wdrożeniem (`db/2026-12-limity-a-tabela.sql`):** tworzy tabelę zdarzeń. Niczego nie usuwa.
2. **Skrypt B, po wdrożeniu (`db/2026-12-limity-b-stare-wpisy.sql`):** w jednej transakcji, z kopią tabel:
   - usuwa wszystkie wpisy `micro_dose`,
   - cofa degradację lub redukcję planka (`plankForearm`, potwierdzone w danych ćwiczeń) i jego ocenę trudności,
   - zakłada sufit planka z zapisanych czasów według 3.2.
3. Po skrypcie B trzeba raz wygenerować plan od nowa. To skasuje ręczne zmiany w planie.

## 7. Testy

- Tabela przypadków dla wyliczania limitów i dopasowania dawki, w tym serie bardzo krótkie i na stronę.
- Scenariusz właściciela: 3×60, wytrzymane 60/60/40, „za trudne” → plan 3×45, bez degradacji.
- Druga ocena „za trudne” na obniżonej dawce → pytanie; odmowa i zgoda.
- Ból 0–10: dotychczasowe testy przechodzą bez zmian. `test_painful_exercise.v2.js` opisuje usuwany znacznik, więc zastąpią go testy czarnej listy i braku wpływu starych znaczników.
- Każde podniesienie sufitu daje wyższą dawkę, a „za trudne” zawsze niższą (wszystkie dawki, jak w symulacji; wyjątkiem jest samo minimum).
- Dolna granica nie działa w innej fazie ani w dzień lekki.
- Usunięcie sesji i zmiana oceny cofają limit.
- Generator: żaden dzień planu nie przekracza sufitu.
- `npm run test:ci`. Testy opisujące dawne `micro_dose` zostaną przepisane, nie wyłączone.

## 8. Kolejność prac

1. Wspólna logika i jej testy.
2. Tabela, zapis treningu, historia.
3. Generator i poprawa planu.
4. Pytania o degradację, awans i sufit.
5. Katalog, czarna lista, usunięcie znacznika „Bolało”.
6. Pozostałe źródła dawki, porządki, wersja, skrypty SQL.

Całość jako jedno wdrożenie. Częściowe zostawiłoby dwa sprzeczne mechanizmy.

## 9. Ryzyka i ograniczenia

- Progi 90%, 75%, 110%, 2 udane treningi i 30 dni to moje założenia, nie normy kliniczne.
- Czas serii liczy się do naciśnięcia przycisku. Spóźnione naciśnięcie zawyża limit.
- Powtórzenia nie są mierzone.
- Telefon ze starą wersją w pamięci nie pokaże pytań i do odświeżenia będzie widział stary plan.
- Limit nie uwzględnia tempa. To samo 10 powtórzeń wolniej będzie cięższe.
- Po przycięciu dawki w istniejącym planie trening może być krótszy. Nie dokładam w zamian innych ćwiczeń do czasu następnego generowania.
- Testy na atrapach bazy nie zastąpią próby na Pana danych po wdrożeniu.

## 10. Rozstrzygnięcia

Właściciela:

1. Limity na serię i na sumę; „za łatwe” oznacza co najmniej tę samą dawkę.
2. Ocena „za trudne” nie obniża częstości ćwiczenia.
3. Dolna granica tylko w tej samej fazie, bez dni lekkich.
4. Pytanie o podniesienie sufitu po 2 udanych treningach.
5. Znacznik „Bolało” znika. Zastępują go „za trudne”, 👎 i czarna lista.
6. Przełącznik trudności w katalogu zastępują limity. Cofana jest tylko degradacja planka.

Moje, do ewentualnej zmiany:

1. Po „za łatwe” generator nadal może dołożyć serię (gdy status bólu jest zielony), jak dziś, ale nie ponad sufit.
2. Dolna granica wygasa po 30 dniach bez ćwiczenia.
3. Limity nie powstają wstecz ze starych ocen, poza plankiem.
