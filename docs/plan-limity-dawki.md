# Plan zmian: limity dawki ćwiczeń (wersja 6.0.0)

Status: plan do akceptacji. Kod aplikacji bez zmian.

## 1. Cel

System pamięta konkretną dawkę ocenioną jako za trudna lub za łatwa i trzyma się jej w każdym kolejnym planie. Zamiana na łatwiejszy albo trudniejszy wariant następuje dopiero po zgodzie użytkownika.

## 2. Co jest dziś źle

1. Okno po treningu opisuje samą redukcję serii jako „lżejszy wariant”.
2. Redukcja serii nie wygasa, więc jedna stara ocena wystarcza do degradacji przy następnej.
3. Redukcja liczy się od dawki generatora w danym dniu, nie od tej, która się nie udała.
4. Zapis treningu nie zmienia wygenerowanego planu.
5. Na sesję obsługiwane jest tylko jedno ćwiczenie. Pozostałe oceny nie zmieniają dawki.
6. Przełącznik „Za łatwe / Idealnie / Za trudne” w katalogu **nie jest w ogóle zapisywany**: serwer ignoruje tę akcję (`update-preference.js`) i nie zwalnia przy tym połączenia z bazą. Wcześniej napisałem, że wpływa na częstość ćwiczenia w planie. To było błędne.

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
- Minimum: seria 10 s lub 3 powtórzenia.
- Tylko ocena jawna. Czas wykonania i domysły aplikacji limitów nie tworzą.

### 3.3. Dolna granica po ocenie „za łatwe”

- Seria i suma równe dawce ocenionej jako łatwa.
- Gdy dochodzi do sufitu lub go przekracza, sufit przesuwa się: suma = 110% granicy, seria = co najmniej granica + 5 s (+1 powtórzenie).
- Gdy nowy sufit spada poniżej dolnej granicy, granica znika. Wygrywa nowsza ocena.
- Nie działa w fazie odciążenia, przy bólu (status żółty lub czerwony) ani przy ograniczeniach zdrowotnych.
- Nie może przekroczyć maksimum ćwiczenia z bazy.

### 3.4. Dopasowanie dawki

Wejście: `n` serii po `s`. Limity: seria `S`, suma `T`.

1. `s1 = min(s, S)`. Gdy `n × s1 ≤ T`, koniec.
2. `s2 = T / n`, w dół do kroku (5 s, 1 powtórzenie).
3. Gdy `s2 ≥ min(s1, 75% S)`, wynik to `n × s2`.
4. W przeciwnym razie `n = n − 1` i wracamy do punktu 1.

Przy `S = 60`, `T = 140`: 3×60 → 3×45, 3×90 → 3×45, 4×60 → 3×45, 2×90 → 2×60, 2×45 bez zmian.

Dolna granica: najpierw wydłużenie serii do jej wartości, potem dodawanie serii (najwyżej do 5), aż suma się zgadza. Sufit stosowany jest na końcu i ma pierwszeństwo.

### 3.5. Podniesienie sufitu po 4 udanych treningach

Udany trening: wszystkie zaplanowane serie wykonane, suma co najmniej 90% sufitu, bez oceny „za trudne” i bez bólu. Po czwartym aplikacja pyta o podniesienie: suma +10% (w górę do 5 s), seria +5 s (+1 powtórzenie). Odmowa zeruje licznik.

### 3.6. Degradacja i awans

- **Degradacja:** pytanie, gdy dawka mieszcząca się w suficie znów dostała „za trudne”. „Zostaję” obniża sufit według 3.2. Po osiągnięciu minimum pytanie wraca.
- **Awans:** pytanie po dwóch ocenach „za łatwe” z rzędu, bez wzrostu bólu.
- Brak odpowiedzi oznacza „zostaję”.
- Gdy zamiennik nie przechodzi reguł sprzętowych lub klinicznych, aplikacja nie pyta.
- Gdy zamiennik jest już w danym dniu, stare ćwiczenie znika bez dublowania.
- Pytań może być kilka po jednym treningu, po jednym na ćwiczenie.

### 3.7. Ból

Bez zmian: 7 dni przerwy, lżejsza wersja po powrocie, przy powtórce łatwiejszy wariant bez pytania. Wpis `micro_dose` powstaje już **wyłącznie** po bólu. Ocena „za trudne” zaznaczona razem z bólem zakłada sufit, ale nie wywołuje pytania.

## 4. Dane

Nowa tabela `user_exercise_limit_events`: użytkownik, ćwiczenie, sesja (może być pusta), rodzaj (`hard`, `easy`, `success`, `raise`, `decline`, `manual`, `clear`), jednostka, seria, suma, data.

Obowiązujący limit wynika z odtworzenia zdarzeń po kolei. Dzięki temu usunięcie sesji albo zmiana oceny w historii cofa limit bez dodatkowych kopii. Jeden wpis na parę (sesja, ćwiczenie, rodzaj) chroni przed podwójnym zapisem.

Limit w sekundach nie dotyczy dawki w powtórzeniach i odwrotnie. Ćwiczenia „MAX” i oddechowe nie mają limitów.

## 5. Zmiany w kodzie

| Obszar | Pliki | Zmiana |
|---|---|---|
| Wspólna logika | nowy `shared/dose-limits-core.js` | wyliczenie limitów ze zdarzeń i dopasowanie dawki, dla serwera i telefonu |
| Zapis treningu | `save-session/*` | zdarzenia dla wszystkich ocenionych ćwiczeń, poprawa planu, lista propozycji w odpowiedzi, wszystko w jednej transakcji |
| AMPS | `_amps-engine.js` | `micro_dose` tylko po bólu; awans i degradacja jako propozycja; usunięcie `-1` serii za „trudne” |
| Decyzje | nowy `adaptation-decision.js` | przyjęcie lub odmowa degradacji, awansu, podniesienia sufitu; serwer sprawdza zasadność |
| Generator | `generate-plan/repositories.js`, `engine.js` | limity stosowane po wszystkich mnożnikach; dopełnianie i skracanie sesji ich nie łamie |
| Poprawa planu | nowy moduł serwera | dni od dzisiaj: tylko dawka i podmiana danego ćwiczenia; nowe `id` planu, żeby telefon nie nadpisał go starą kopią |
| Historia | `update-exercise-log.js`, `delete-session.js` | przeliczenie zdarzeń i planu |
| Inne źródła dawki | `protocolGenerator.js`, `workoutMixer.js`, `ui/screens/training.js` | sufit przy protokołach, suwaku czasu i zamianie ćwiczenia |
| Podsumowanie | `ui/screens/summary.js`, `ui/modals.js` | pytania z dwoma przyciskami; informacja o nowym limicie; podmiana planu i czyszczenie dzisiejszej kopii |
| Katalog | `ui/screens/library.js`, `ui/modals.js`, nowy `exercise-limits.js`, `get-user-preferences.js` | znacznik „seria ≤ 60 s · suma ≤ 140 s”, filtr „Z limitem”, edycja i kasowanie, cofnięcie zamiany wariantu; przełącznik trudności i stare filtry znikają |
| Porządki | `update-preference.js`, `delete-user-data.js`, `service-worker.js`, `package.json`, `README.md` | naprawa niezwalnianego połączenia, nowa tabela w usuwaniu konta, nowy plik w cache, wersja 6.0.0 |

Ręczna edycja dawki przez użytkownika nie jest przycinana. Suwak czasu nie podlega dolnej granicy.

## 6. Baza (uruchamiane ręcznie w Neon → SQL Editor)

1. **Skrypt A, przed wdrożeniem:** tworzy tabelę zdarzeń. Niczego nie usuwa.
2. **Skrypt B, po wdrożeniu:** w jednej transakcji, z kopią tabel:
   - usuwa wpisy `micro_dose` dla ćwiczeń, które w historii nie były oznaczone jako bolesne,
   - cofa degradację lub redukcję planka (zakładam `plankForearm`, skrypt sprawdzi to w historii) i jego ocenę trudności,
   - zakłada sufit planka z zapisanych czasów według 3.2.
3. Po skrypcie B trzeba raz wygenerować plan od nowa. To skasuje ręczne zmiany w planie.

## 7. Testy

- Tabela przypadków dla wyliczania limitów i dopasowania dawki, w tym serie bardzo krótkie i na stronę.
- Scenariusz właściciela: 3×60, wytrzymane 60/60/40, „za trudne” → plan 3×45, bez degradacji.
- Druga ocena „za trudne” na obniżonej dawce → pytanie; odmowa i zgoda.
- Ból: dotychczasowe testy przechodzą bez zmian.
- Usunięcie sesji i zmiana oceny cofają limit.
- Generator: żaden dzień planu nie przekracza sufitu.
- `npm run test:ci`. Testy opisujące dawne `micro_dose` zostaną przepisane, nie wyłączone.

## 8. Kolejność prac

1. Wspólna logika i jej testy.
2. Tabela, zapis treningu, historia.
3. Generator i poprawa planu.
4. Pytania o degradację, awans i sufit.
5. Katalog.
6. Pozostałe źródła dawki, porządki, wersja, skrypty SQL.

Całość jako jedno wdrożenie. Częściowe zostawiłoby dwa sprzeczne mechanizmy.

## 9. Ryzyka i ograniczenia

- Progi 90%, 75%, 110% i 4 treningi to moje założenia, nie normy kliniczne.
- Czas serii liczy się do naciśnięcia przycisku. Spóźnione naciśnięcie zawyża limit.
- Powtórzenia nie są mierzone.
- Limit nie uwzględnia tempa. To samo 10 powtórzeń wolniej będzie cięższe.
- Po przycięciu dawki w istniejącym planie trening może być krótszy. Nie dokładam w zamian innych ćwiczeń do czasu następnego generowania.
- Testy na atrapach bazy nie zastąpią próby na Pana danych po wdrożeniu.

## 10. Moje rozstrzygnięcia do potwierdzenia

1. Po „za łatwe” generator nadal może dołożyć serię, jak robi to dziś.
2. Ocena „trudne” nadal obniża częstość ćwiczenia w planie. Skasowanie limitu w katalogu usuwa też tę ocenę.
3. Przy bólu zachowanie zostaje bez pytań.
