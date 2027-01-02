# Aplikacja Treningowa (Smart Rehab PWA) v5.8.0

Zaawansowana aplikacja PWA (Progressive Web App) łącząca inteligentny trening siłowy z nowoczesną rehabilitacją. System wykorzystuje architekturę Serverless (Netlify Functions + Neon DB) oraz silnik **"Adaptive Calendar Engine (ACE)"**, który zamiast sztywnych planów tygodniowych generuje dynamiczne, "kroczące" okno treningowe dopasowane do realnego kalendarza użytkownika.

## ✅ Kontrola jakości (lokalnie)

## 📦 Polityka lockfile

Repo utrzymuje `package-lock.json` i używa `npm ci` w CI/CD dla powtarzalnych, deterministycznych instalacji. Usunięcie lockfile może powodować różnice wersji między środowiskami i niereprodukowalne błędy.


* `npm run lint` — uruchamia `stylelint` oraz pełny lint JS (`ESLint + smoke syntax check`).
* `npm run smoke` — uruchamia smoke check manifestu i check spójności assetów/ścieżek.
* `npm run test:ci` — pełny gate lokalny: testy + lint + smoke (analogicznie do CI).

## 📌 Aktualny kontrakt zapisu sesji (`save-session`)

Po zapisaniu sesji frontend wysyła wyłącznie aktywnie wspierane pola:

* `exerciseRatings`
* `exerciseDifficultyRatings`
* `sessionLog`
* `startedAt`
* `completedAt`
* `notes`
* pozostałe wymagane metadane sesji (`planId`, `sessionId`, `trainingDayId`, `trainingTitle`, `status`, `netDurationSeconds`)

* `feedback` (opcjonalne): `{ type: 'pain_monitoring', schema_version: 1, during: { max_nprs } }`, najwyższy ból 0–10 w trakcie treningu (przed treningiem nie pytamy; starsze sesje mają jeszcze `baseline_nprs`)

Status bólu wynika z `during.max_nprs`: do 5 zielony (progresja), 6–7 bursztynowy, od 8 czerwony. Sesja bez oceny bólu ma status „nieznany”.
Oceny „za trudne” i „za łatwe” tworzą limity dawki ćwiczenia ([`docs/plan-limity-dawki.md`](docs/plan-limity-dawki.md)). Odpowiedź `save-session` zawiera `limits`, `limitChanges`, `plan` (gdy został poprawiony) oraz `proposals`: pytania o podniesienie limitu albo zmianę wariantu, na które odpowiada `adaptation-decision`.
Pole `sessionLog[].painful` w starszych treningach to usunięty znacznik „Bolało”; niczego już nie zmienia.
Aplikacja nie pyta już o ból następnego dnia. Endpoint `patch-session-feedback` i pole `after24h` zostają dla starszych danych; `save-session` odrzuca `after24h`.

Jeżeli plan nie odświeżył się po zgłoszonym bólu, treningi są wstrzymane do udanego przeliczenia (`redirectIfTrainingOnHold`).

## 🛑 Bezpieczeństwo

* `shared/clinical-core/index.js`: jedna funkcja `evaluateExerciseSafety` dla planu, protokołów, zamiany ćwiczenia i atlasu.
* `shared/clinical-core/triage.js`: objawy alarmowe, ich pilność i treść zaleceń.
* `settings.safety_block`: wstrzymuje plan i protokoły. Ustawia ją `generate-plan` albo `patch-session-feedback`; `save-settings` nie może jej usunąć, a nową przyjmuje tylko w polu `raise_safety_block`. Znika po ponownej ankiecie bez objawów i ze zgodą lekarza dla tej konkretnej blokady (`cleared_block_created_at`).
* `settings.pain_answers_at`: data ostatniej ankiety o bólu według serwera. Zielone sesje sprzed tej daty nie znoszą zgłoszonych ograniczeń.
* `save-settings` przyjmuje z przeglądarki tylko preferencje, dni treningowe i ręczne zmiany w bieżącym planie. Ankietę zmienia wyłącznie `generate-plan`.
* `screening_version: 2` w ankiecie oznacza komplet nowych pytań. Starsze konta działają na dotychczasowych odpowiedziach do ponownej ankiety.
* Zmiany danych ćwiczeń: w Atlasie (patrz „Zarządzanie bazą ćwiczeń”), a zbiorcze skryptami z `db/`. Projekt reguł dla ukrytych rozpoznań: `docs/reguly-rozpoznan-projekt.md`.

---

## 🚀 Kluczowe Funkcjonalności

### 🌊 Phase Manager (Silnik Periodyzacji)
System nie generuje już "przypadkowych" treningów. Każdy użytkownik znajduje się w konkretnej **Fazie Treningowej**, która determinuje dobór ćwiczeń, objętość i tempo.

*   **Blueprints (Szablony):** Sekwencje faz dopasowane do celu (np. *Siła*: Control → Capacity → Strength → Deload).
*   **Progress Clock:** Licznik sesji steruje przejściem do kolejnej fazy.
    *   *Target Reached:* Użytkownik wykonał założoną liczbę sesji → Level Up.
    *   *Time Cap (Soft Progression):* Użytkownik trenował zbyt rzadko → Wymuszona zmiana bodźca (anty-stagnacja).
*   **Safety Override:** Automatyczne wykrywanie stanów zagrożenia.
    *   **Rehab Mode:** Wymuszany przy wysokim bólu. Skupia się na izometrii i mobilności.
    *   **Deload Mode:** Wymuszany przy wysokim skumulowanym zmęczeniu (Acute Fatigue > 80).

### ⚡ AMPS (Adaptive Multi-Dimensional Progression System)
System zbierania i analizy danych w trakcie treningu, mający na celu precyzyjne sterowanie obciążeniem (Autoregulacja).

*   **Inference Engine (Silnik Wnioskowania):**
    *   Działa na Backendzie (`save-session.js`).
    *   Jeśli użytkownik pominie ocenę, system **wnioskuje** ją na podstawie ogólnego zmęczenia, historii i kontekstu sesji. Zapewnia to ciągłość danych analitycznych.

### ⚙️ Explicit Pacing & Metadata
Zastąpiono algorytmiczne "zgadywanie" tempa twardymi danymi z bazy.
*   Każde ćwiczenie posiada w bazie dedykowane kolumny tempa dla różnych faz (np. `tempo_strength`, `tempo_control`).
*   **Efekt:** To samo ćwiczenie (np. Przysiad) w fazie *Control* jest wykonywane w tempie **3-1-3** (nauka), a w fazie *Strength* w tempie **Dynamicznym**.

### 🛡️ Generator & Validator (Safety Net)
Proces generowania planu został wzbogacony o **Phase Context Pipeline**:
1.  **Context Build:** Generator pobiera stan fazy i override'y z bazy.
2.  **Scoring (G2):** Ćwiczenia są punktowane pod kątem pasowania do fazy (np. w fazie *Metabolic* promowane są ćwiczenia o wysokiej intensywności).
3.  **Prescription (G3):** Narzucanie liczby serii i powtórzeń przez fazę (np. *Strength* wymusza 3-6 powt., *Deload* ucina objętość o 40%).
4.  **Validation (G4):** Ostatnia linia obrony. Jeśli generator wylosuje zbyt trudne ćwiczenie dla fazy *Rehab*, walidator automatycznie je "osłabi" lub odrzuci.

### 📅 Adaptive Calendar Engine (ACE)
Rewolucja w planowaniu treningów. Zamiast statycznego "Planu A" na 4 tygodnie, system działa w modelu **Rolling Window (Kroczące Okno)**:
*   **Planowanie ciągłe:** System zawsze utrzymuje plan na 7 dni do przodu od "Dzisiaj".
*   **Auto-Synchronizacja:** Przy każdym uruchomieniu aplikacja sprawdza, czy plan jest aktualny. Jeśli minął dzień lub brakuje danych, backend automatycznie "dopycha" brakujące dni w tle.
*   **Reality Check:** Algorytm analizuje historię z ostatnich 24-72h. Jeśli ominąłeś trening, dzisiejsza sesja zostanie zmodyfikowana (np. zwiększona objętość "Carry Over"). Jeśli trenowałeś ekstra, dzisiejsza sesja będzie lżejsza ("Fatigue Management").

### 🧠 Adaptive Pacing & Recalculation
System uczy się tempa użytkownika, aby estymacje czasu trwania sesji były idealnie dopasowane.
*   **Analiza Historii:** Backend wylicza medianę czasu wykonania jednego powtórzenia dla każdego ćwiczenia.
*   **Manualna Rekalibracja:** Funkcja przeliczania statystyk na żądanie analizuje całą historię treningową.

### ⏱️ Centralized Pacing Engine
Architektura **Explicit Base Rest**. Logika doboru przerw regeneracyjnych (regeneracja ATP, układ nerwowy, metabolizm) została przeniesiona w 100% na Backend.
*   **Fizjologiczna Baza:** Backend przypisuje każdemu ćwiczeniu idealny czas przerwy (np. 60s dla Siły, 35s dla Neurodynamiki) w momencie generowania planu.
*   **User Scaling:** Frontend nie "zgaduje" kategorii ćwiczenia. Jedynie skaluje otrzymaną wartość bazową przez suwak preferencji użytkownika (np. x0.8 dla "Szybki trening").
*   **Spójność:** Gwarantuje, że czas estymowany na Dashboardzie jest matematycznie identyczny z czasem wykonywania treningu.

### 🛡️ Session Recovery (Crash Protection)
*   **Stan sesji:** Pozycja w treningu, czasy serii, timer i logi są zapisywane lokalnie co 2 sekundy.
*   **Auto-Resume:** Po odświeżeniu strony aplikacja oferuje wznowienie treningu, uwzględniając czas przerwy.

### 🏥 Clinical Engine v6.0 (Safety First)
Zaawansowany silnik reguł współdzielony między Frontend i Backend:
*   **Knee & Spine Protection:** Blokuje wysokie obciążenia (High Load) u osób zdiagnozowanych (np. chondromalacia, dyskopatia) lub zgłaszających ostry ból.
*   **Wzorce Tolerancji:** Wyklucza ruchy (zgięcie/wyprost), które historycznie nasilały ból u danego użytkownika.
*   **Fatigue Filter:** Jeśli system wykryje przemęczenie (np. 3 dni treningowe z rzędu), automatycznie blokuje ćwiczenia o najwyższym poziomie trudności (Lvl 4-5) w kolejnym dniu.

---

## 🧠 Moduły Logiczne (Backend)

### 1. Phase Manager Core (`_phase-manager.js`)
Mózg operacji. Zarządza stanem (JSON), decyduje o aktywnej fazie (czy Override?), obsługuje detraining (powrót po przerwie >21 dni) i resetuje cykl przy zmianie celu głównego.

### 2. Phase Catalog (`_phase-catalog.js`)
Statyczna konfiguracja reguł biznesowych:
*   Definicje faz (Control, Mobility, Capacity, Strength, Metabolic).
*   Mapowanie Cel -> Sekwencja Faz.
*   Zasady doboru `target_sessions` w zależności od poziomu zaawansowania (Beginner vs Advanced).

### 3. Virtual Physio (Rolling Planner)
Generator oparty na pętli kalendarzowej, a nie sekwencyjnej.
*   **Schedule Pattern:** Użytkownik wybiera konkretne dni tygodnia (np. Pn, Śr, Pt). System generuje treningi tylko w te dni, a w pozostałe wstawia regenerację.
*   **Frequency Scaling:** Algorytm analizuje gęstość treningów.
    *   *Wysoka częstotliwość (5-7 dni):* Lżejsze sesje, mniejsza objętość na sesję (uniknięcie wypalenia CUN).
    *   *Niska częstotliwość (1-2 dni):* Cięższe sesje, maksymalizacja bodźca ("Weekend Warrior").
*   **Global Freshness:** Algorytm pamięta użycie mięśni w obrębie całego generowanego okna, aby uniknąć katowania tej samej partii dzień po dniu.

### 4. Workout Mixer Lite
Obsługa modyfikacji "w locie" (podczas trwania treningu):
*   **Smart Swap:** Wymiana ćwiczenia na bezpieczną alternatywę z tej samej kategorii biomechanicznej (np. z powodu braku sprzętu).
*   **Limity:** dawka zamiennika nie przekracza jego maksimum z bazy ani limitu użytkownika.

### 5. Smart Progression Engine (Fluid Logic)
Nowatorski model **Progresji Probabilistycznej**, który działa podczas **generowania nowego planu**. Zastępuje sztywne podmienianie ćwiczeń logiką opartą na wagach.

*   **Zasada Bezpieczeństwa (Fail-Safe):** Nawet jeśli użytkownik odblokował trudniejsze ćwiczenie (Ewolucja), system najpierw sprawdza, czy posiada on wymagany sprzęt i czy stan kliniczny na to pozwala. Jeśli nie – override jest ignorowany.
*   **Limity dawki:** „za trudne” ustawia sufit (najdłuższa seria i suma serii), „za łatwe” dolną granicę. Wynikają z tabeli `user_exercise_limit_events`, a liczy je `shared/dose-limits-core.js`. Zamiana wariantu i podniesienie sufitu następują dopiero po zgodzie użytkownika.
*   **Zamiana wariantu:** ćwiczenie zastąpione wypada z puli, a nowy wariant ma wyższą wagę (x3) w części głównej. Gdy nowego wariantu nie wolno teraz użyć (sprzęt, ból, faza), zostaje dotychczasowe ćwiczenie. Przy sprzecznych wpisach wygrywa nowszy.
*   Zasady układania sesji i źródła: [`docs/dobor-cwiczen.md`](docs/dobor-cwiczen.md).

### 6. Feedback Loop (Affinity + kolejne generacje planu)
Mechanizm adaptacji oparty na zapisie preferencji (`affinity_score`, `difficulty_rating`) podczas zapisu sesji i wykorzystaniu tych sygnałów przy **następnych** generacjach planu.

*   **Like/Dislike (Affinity):** Aktualizuje `affinity_score`, który zmienia wagę ćwiczenia od x0,2 do x1,5. Jedno „nie lubię” to x0,6.
*   **Trudność (`difficulty_rating`):** nie wpływa na dobór ćwiczeń, tylko na wzór obciążenia treningu. Dawki pilnują limity.
*   **Kontrakt `save-session` (jawny):**
    * `exerciseRatings[]` → `{ exerciseId: string, action: 'like' | 'dislike' }`
    * `exerciseDifficultyRatings[]` → `{ exerciseId: string, difficultyRating: -1 | 0 | 1 }`
    * Każdy kanał jest walidowany niezależnie; wartości spoza kontraktu są odrzucane kodem `400`.
*   **Bieżący plan:** po zapisie treningu, zmianie oceny, zmianie limitu i dodaniu do czarnej listy serwer poprawia w ułożonym planie tylko to ćwiczenie (`_plan-patch.js`).

### 7. Bio-Protocol Hub (Front-end)
Sesje celowane generowane natychmiastowo po stronie klienta (Time-Boxing):
*   ⚡ **Neuro:** Ślizgi nerwowe.
*   🌊 **Flow:** Mobilność całego ciała.
*   🔥 **Metabolic Burn:** Intensywne spalanie Low-Impact.
*   🧗 **Ladder:** Budowanie progresji technicznej.

### 8. Pacing Engine (`_pacing-engine.js`)
Centralny moduł "medyczny" odpowiedzialny za parametry czasowe.
*   Przyjmuje definicję ćwiczenia (kategoria, trudność, typ).
*   Zwraca obiekt `calculated_timing` zawierający:
    *   `baseRestSeconds`: Bazowy czas przerwy fizjologicznej (np. 35s dla Neuro, 60s dla Siły).
    *   `baseTransitionSeconds`: Czas na zmianę pozycji.
---

## 🧪 Testy (Jakość Kodu)
Projekt posiada zestaw testów regresyjnych w katalogu `/tests`:
*   **Safety Tests:** Weryfikacja czy Clinical Engine poprawnie blokuje ćwiczenia niebezpieczne (np. rotacja przy przepuklinie).
*   **Data Integrity:** Sprawdzenie czy generator planów poprawnie wstrzykuje obiekt `calculated_timing`.
*   **Plany na pełnej bazie:** `tests/test_clinical_plan_safety.v2.js` losuje plany dla 18 profili na 235 ćwiczeniach (`PLANS_PER_PROFILE=300` daje pełną symulację, `EXERCISES_FIXTURE` podmienia bazę).
*   **Calc Logic:** Testy jednostkowe przeliczania przerw na frontendzie.

---

## 📂 Pełna Struktura Plików

```text
/ExerciseApp
│
├── index.html                  # Główny kontener SPA + mount screenów i shell UI
├── style.css                   # Główny punkt wejścia CSS (importy z /css)
├── app.js                      # Bootstrap aplikacji, routing, rejestracje globalne (✅ legacy-free)
├── state.js                    # Globalny stan aplikacji
├── dom.js                      # Mapa referencji DOM i screenów
├── utils.js                    # Narzędzia wspólne (daty, parsowanie, helpery UI)
├── auth.js                     # Integracja Auth0 + token flow
├── dataStore.js                # Facade API do warstw store (🔧 warstwa przejściowa po rozbiciu)
├── apiClient.js                # Wspólny klient requestów FE→Netlify
├── historyStore.js             # Moduł historii treningów (✅ legacy-free)
├── preferencesStore.js         # Moduł preferencji ćwiczeń (✅ legacy-free)
├── settingsStore.js            # Moduł ustawień i konfiguracji użytkownika (✅ legacy-free)
├── sessionRecovery.js          # Odtwarzanie sesji/guard dla aktywnego treningu
│
├── LOGIKA TRENINGU I SILNIKI FE:
│   ├── training.js             # Orkiestrator sesji treningowej (🔧 po refactoringu trwa dalsze odchudzanie)
│   ├── training/
│   │   ├── castSync.js         # Synchronizacja stanu z Google Cast
│   │   ├── flatPlanGenerator.js# Generowanie płaskiego planu sesji
│   │   ├── sessionBackup.js    # Backup i resume sesji
│   │   └── uiBridge.js         # Adapter komunikacji trening ↔ UI
│   ├── clinicalEngine.js       # Adapter FE do shared/clinical-core
│   ├── protocolGenerator.js    # Generator Bio-Protocol Hub (booster/flow/calm...)
│   ├── workoutMixer.js         # Ręczna wymiana ćwiczeń
│   ├── exerciseAdminStore.js   # Zmiany w bazie ćwiczeń (właściciel)
│   ├── doseLimits.js           # Limity dawki po stronie telefonu
│   ├── timer.js                # Timer, pacing audio i liczniki
│   ├── tts.js                  # Text-to-Speech
│   ├── cast.js                 # Google Cast sender
│   └── gamification.js         # Poziomy, streak i metryki grywalizacji
│
├── UI:
│   ├── ui.js                   # Eksporter modułów UI
│   └── ui/
│       ├── core.js             # Nawigacja, loader, wake lock
│       ├── templates.js        # Szablony i render helpery
│       ├── modals.js           # Dialogi i akcje modalne
│       ├── wizard.js           # Wizard konfiguracji użytkownika
│       ├── wizardCanonical.js  # Mapowanie do kanonicznych wartości wizarda
│       └── screens/
│           ├── dashboard.js    # Ekran główny
│           ├── training.js     # Widok treningu
│           ├── history.js      # Historia sesji
│           ├── library.js      # Atlas ćwiczeń: ekran i zdarzenia
│           ├── libraryFilters.js # Atlas: partie ciała, zakładki, filtry
│           ├── libraryCard.js  # Atlas: wiersz i karta ćwiczenia
│           ├── exerciseEditor.js # Dodawanie, edycja i usuwanie ćwiczeń (właściciel)
│           ├── settings.js     # Ustawienia
│           ├── summary.js      # Podsumowanie treningu
│           └── help.js         # Pomoc i instrukcje
│
├── STYLE:
│   └── css/
│       ├── variables.css       # Tokeny stylu i zmienne globalne
│       ├── global.css          # Layout i elementy współdzielone
│       ├── dashboard.css       # Style dashboard
│       ├── training.css        # Style trybu treningowego
│       ├── progress-bar.css    # Pasek postępu: tryb focus i telewizor
│       ├── modules.css         # Style ekranów modułowych
│       ├── atlas.css           # Atlas ćwiczeń
│       ├── editor.css          # Formularz ćwiczenia
│       └── responsive.css      # Media queries
│
├── SHARED (FE/BE):
│   └── shared/
│       ├── clinical-core/
│       │   ├── contracts.js    # Kontrakty reguł klinicznych
│       │   └── index.js        # Wspólny rdzeń clinical rules (✅ legacy-free)
│       ├── dose-limits-core.js          # Reguły limitów dawki
│       ├── exercise-dictionary.js       # Pola ćwiczenia, dozwolone wartości i polskie nazwy
│       ├── garmin-catalog.json          # Kategorie i ćwiczenia Garmina (z @garmin/fitsdk)
│       ├── wizard-canonical-values.js   # Słowniki kanoniczne wizarda (JS)
│       ├── wizard-canonical-values.json # Słowniki kanoniczne wizarda (JSON źródłowy)
│       ├── exercise-difficulty-rating.mjs # Kontrakt i normalizacja difficulty rating
│       └── summary-feedback-payload.mjs   # Kontrakt payloadu ocen ćwiczeń (affinity)
│
├── BACKEND (NETLIFY FUNCTIONS):
│   └── netlify/functions/
│       ├── generate-plan.js         # Wejście generatora planu (🔧 orchestrator po rozbiciu)
│       ├── save-session.js          # Wejście zapisu sesji (🔧 orchestrator po rozbiciu)
│       ├── get-*.js / update-*.js / delete-*.js # Endpointy API
│       ├── _auth-helper.js          # Auth helper + db pool
│       ├── _clinical-rule-engine.js # Adapter BE do shared/clinical-core
│       ├── adaptation-decision.js   # Odpowiedzi na pytania po treningu
│       ├── exercise-limits.js       # Zmiana limitów z katalogu
│       ├── manage-exercise.js       # Odczyt, dodanie, zmiana i usunięcie ćwiczenia (właściciel)
│       ├── _owner.js                # Kto jest właścicielem aplikacji
│       ├── _exercise-record.js      # Walidacja ćwiczenia i progresji
│       ├── _exercise-svg.js         # Walidacja animacji
│       ├── _dose-limits.js          # Zdarzenia i limity dawki
│       ├── _plan-patch.js           # Poprawki w ułożonym planie
│       ├── _exercise-variants.js    # Dozwolone zamienniki ćwiczeń
│       ├── _pacing-engine.js        # Silnik pacingu czasowego
│       ├── _phase-manager.js        # Zarządzanie fazami planu
│       ├── _fatigue-calculator.js   # Kalkulacja zmęczenia i obciążenia
│       ├── _wizard-canonical.js     # Kanonizacja słowników wizarda po stronie BE
│       └── _*.js (pozostałe helpery) # Moduły pomocnicze i guardrails
│
├── PWA / ASSETY:
│   ├── manifest.json            # Manifest PWA (aktywny i linkowany z index/service worker)
│   ├── service-worker.js        # Cache shell + asset strategy
│   ├── icons/                   # Ikony aplikacji i sprite SVG
│   ├── privacy.html             # Polityka prywatności
│   └── terms.html               # Regulamin
│
├── TV RECEIVER:
│   └── receiver/
│       ├── index.html
│       ├── style.css
│       └── receiver.js
│
├── TESTY I JAKOŚĆ:
│   ├── tests/                   # Testy regresyjne + kontraktowe + smoke
│   ├── eslint.config.mjs        # Konfiguracja ESLint
│   ├── .stylelintrc.json        # Konfiguracja Stylelint
│   └── .github/workflows/       # CI quality gate + clinical parity
│
└── KONFIGURACJA:
    ├── package.json             # Zależności i wersja aplikacji
    ├── netlify.toml             # Konfiguracja Netlify
    └── deno.lock                # Lockfile narzędzi używanych w projekcie
```

## 🗄 Struktura Bazy Danych (PostgreSQL)

Baza danych hostowana na **Neon (Serverless Postgres)**. Poniżej schemat kluczowych tabel.

### 1. `users`
Tabela główna użytkowników (powiązana z Auth0 ID).
*   `id` (PK, VARCHAR): Auth0 User ID.
*   `created_at` (TIMESTAMP).

### 2. `exercises`
Katalog ćwiczeń (Baza Wiedzy).
*   `id` (PK, VARCHAR): Unikalny slug (np. `deadBug`).
*   `name` (VARCHAR): Nazwa wyświetlana.
*   `description` (TEXT): Instrukcja.
*   `equipment` (VARCHAR): Tablica znormalizowanych nazw (np. {mata, hantle})
*   `category_id` (VARCHAR): Kategoria biomechaniczna (np. `core_anti_extension`).
*   `difficulty_level` (INT): 1-5.
*   `pain_relief_zones` (TEXT[]): Tagi medyczne.
*   `animation_svg` (TEXT): Kod SVG animacji.
*   `default_tempo` (VARCHAR): Np. "2-0-2".
*   `tempo_control` (VARCHAR): Np. "2-0-2".
*   `tempo_mobility` (VARCHAR): Np. "2-0-2".
*   `tempo_capacity` (VARCHAR): Np. "2-0-2".
*   `tempo_strength` (VARCHAR): Np. "2-0-2".
*   `tempo_metabolic` (VARCHAR): Np. "2-0-2".
*   `tempo_rehab` (VARCHAR): Np. "2-0-2".
*   `is_unilateral` (BOOLEAN): Czy wykonywane jednostronnie i wymaga jawnej zmiany strony/ustawienia pomiędzy pracą na lewą i prawą stronę.
*   `max_recommended_reps` (INT).
*   `max_recommended_duration` (INT).
*   `primary_plane` (VARCHAR): Płaszczyzna ruchu (flexion/extension/rotation/lateral_flexion/multi).
*   `position` (VARCHAR): Pozycja wyjściowa (standing/sitting/kneeling/quadruped/supine/prone).
*   `is_foot_loading` (BOOLEAN): Czy ćwiczenie obciąża stopę (dla kontuzji)

### 3. `user_settings`
Przechowuje konfigurację oraz **wygenerowany plan dynamiczny**.
*   `user_id` (FK, VARCHAR).
*   Pole `settings` (JSONB) przechowuje teraz nowy format planu:
    **   `wizardData.schedule_pattern`: Tablica int `[1, 3, 5]` (dni treningowe).
    **  `dynamicPlanData`: Obiekt typu `RollingPlan`:
        ```json
        {
        "id": "rolling-1715000...",
        "days": [
            { "date": "2025-05-27", "type": "workout", "title": "Trening Wtorek", ... },
            { "date": "2025-05-28", "type": "rest", "title": "Regeneracja", ... }
        ]
        }
        ```
    ** `phase_manager`:
        ```json
            {
            "phase_manager": {
                "version": 1,
                "template_id": "strength",
                "current_phase_stats": {
                "phase_id": "capacity",
                "sessions_completed": 4,
                "target_sessions": 12
                },
                "override": {
                "mode": "deload",
                "reason": "high_fatigue"
                },
                "history": { ... }
            }
            }
        ```
*   `updated_at` (TIMESTAMP).

### 4. `training_sessions`
Historia wykonanych treningów.
*   `session_id` (PK, BIGINT).
*   `user_id` (FK, VARCHAR).
*   `plan_id` (VARCHAR).
*   `started_at` (TIMESTAMP).
*   `completed_at` (TIMESTAMP).
*   `session_data` (JSONB): Rozszerzona struktura logów zawierająca dane AMPS:
    ```json
    {
      "sessionLog": [
        {
          "exerciseId": "deadBug",
          "rating": "ok",       // Enum: good/ok/hard/skipped
          "rir": 2,             // Int: Rezerwa powtórzeń
          "tech": 8,            // Int: Ocena techniki (1-10)
          "inferred": true      // Bool: Czy system zgadł ocenę?
        }
      ]
    }
    ```

### 5. `user_exercise_blacklist`
Lista ćwiczeń zablokowanych przez użytkownika.
*   `user_id` (FK).
*   `exercise_id` (FK).
*   `preferred_replacement_id` (FK, NULLABLE).

### 6. `training_plans` & `plan_days` & `day_exercises`
Struktura dla planów **statycznych** (szablonów).

### 7. `user_integrations`
Nieużywana (dawna integracja ze Stravą; integracja z Garmin nie przechowuje tokenów w tej bazie). Zostaje, by usunięcie konta czyściło stare wpisy.

### 8. `user_plan_overrides`
Przechowuje trwałe zamiany ćwiczeń (Ewolucja/Dewolucja) dokonane przez algorytm lub usera.
*   `user_id` (FK).
*   `original_exercise_id` (FK).
*   `replacement_exercise_id` (FK).
*   `reason` (TEXT): np. "flare-up", "monotony", "progression".

### 9. `user_exercise_preferences` (NOWOŚĆ)
Przechowuje relację emocjonalną i percepcyjną użytkownika z ćwiczeniem.
*   `user_id` (PK, FK): Kto ocenia.
*   `exercise_id` (PK, FK): Co ocenia.
*   `affinity_score` (INT): Punkty od -100 do +100. Wpływają na częstotliwość losowania.
*   `difficulty_rating` (INT): Flaga trudności (-1: Za łatwe, 0: OK, 1: Za trudne).
*   `updated_at` (TIMESTAMP).

### 10. `user_exercise_stats`
Analityka tempa:
*   `avg_seconds_per_rep`: Średni czas wykonania jednego powtórzenia przez użytkownika. Używane przez silnik estymacji czasu.

### 11. `user_exercise_limit_events`
Zdarzenia, z których wynikają limity dawki (`db/2026-12-limity-a-tabela.sql`). Samych limitów nie zapisujemy.
*   `exercise_id`, `session_id` (pusty przy zmianach z katalogu), `created_at` (data treningu albo decyzji).
*   `kind`: `hard`, `easy`, `success`, `raise`, `raise_declined`, `promotion_declined`, `manual`, `clear`, `clear_ceiling`, `clear_floor`.
*   `unit` (`sec`/`reps`), `sets`, `set_value` (jedna seria), `total_value` (suma), `phase`.
---

## ✏️ Zarządzanie bazą ćwiczeń

Właściciel dodaje, zmienia i usuwa ćwiczenia w Atlasie. Właścicielem jest konto z `GARMIN_OWNER_USER_ID`; pozostałe zmienne Garmina nie są potrzebne. Bez tej zmiennej (także w Deploy Preview) edycja jest wyłączona.

* `manage-exercise.js` przy każdym żądaniu sprawdza token Auth0 i właściciela. Ukrycie przycisków nie jest zabezpieczeniem.
* Pola, dozwolone wartości i polskie nazwy: `shared/exercise-dictionary.js`. Puste pole kliniczne zatrzymuje zapis i nigdy nie dostaje wartości domyślnej. Aplikacja sprawdza kompletność, nie poprawność medyczną.
* Progresja: pętla albo nieistniejące ćwiczenie zatrzymuje zapis; różnica poziomu spoza 0–1 i skok z małego na duże obciążenie wymagają potwierdzenia.
* Potwierdzenia wymagają też dwie możliwe sprzeczności: „Obciąża stopę: nie” przy pozycji stojącej albo wstrząsach oraz „Dobre przy nietolerancji” przy ruchu kręgosłupa innym niż neutralny.
* Zmiana trafia od razu do ułożonego planu właściciela. Inne konta mają starą wersję do wygenerowania następnego planu. Gdy po zmianie ćwiczenie przestaje być dozwolone, w planie zastępuje je zamiennik.
* Zmiana i usunięcie wymagają wersji rekordu, którą wczytał formularz. Gdy ćwiczenie zmieniono w międzyczasie, serwer odmawia (409).
* Animacje aplikacja i telewizor pokazują wyłącznie jako obrazy (`createAnimationImage` w `utils.js`), nigdy jako kod w stronie, więc ich skrypty, style i adresy zewnętrzne nie działają. Dodatkowo nowa animacja musi być poprawnym XML z samych elementów rysunkowych. `style`, `class`, `<style>` i adresy zewnętrzne (także zakodowane) są zabronione (`_exercise-svg.js`). Animacje już zapisane w bazie są sprawdzane dopiero przy zmianie.
* Zapisy danych ćwiczenia (trening, ocena, limit, zamiana) blokują jego wiersz (`FOR KEY SHARE`) do końca transakcji, bo tabele limitów, ocen i zamian nie mają klucza obcego. Usunięcie czeka na trwający zapis, a zapis na trwające usunięcie.
* **Usunięcie jest trwałe**: znikają też limity, oceny, statystyki, zamiany i wpisy na czarnej liście wszystkich użytkowników, a progresje zostają rozpięte. Baza kasuje też wiersze nieużywanej tabeli `day_exercises` (`ON DELETE CASCADE`). Historia treningów zostaje. Id usuniętego ćwiczenia, które jest w historii, nie zostanie użyte ponownie. Przywrócić je można tylko z kopii: **przed każdym usuwaniem** uruchom `db/2027-01-kopia-przed-usuwaniem.sql` (sama tabela `exercises` nie wystarcza), a potem w razie potrzeby `db/2027-01-przywrocenie-cwiczenia.sql`.
* Ćwiczenia łączące dwa kierunki ruchu kręgosłupa są wpisane z nazwy w `shared/clinical-core/index.js`; nowe ćwiczenie tego typu wymaga zmiany w kodzie.

## ⌚ Integracja z Garmin Connect

Zakończony trening trafia do Garmin Connect przez mikroserwis [garmin-uploader-api](https://github.com/AdamWojciechowskiPL/-garmin-uploader-api) na Railway, który korzysta z jednego konta Garmin. Dlatego wysyłać może tylko właściciel aplikacji.

### Konfiguracja Netlify

*Site configuration → Environment variables*, zakres **Functions**, kontekst **Production**:

| Zmienna | Wartość |
| --- | --- |
| `GARMIN_UPLOADER_URL` | `https://garmin-uploader-api-production.up.railway.app` |
| `GARMIN_UPLOADER_API_KEY` | ta sama wartość co `API_SECRET` na Railway (oznacz jako sekret) |
| `GARMIN_OWNER_USER_ID` | identyfikator właściciela z Auth0: *User Management → Users → user_id* (np. `auth0\|abc123` lub `google-oauth2\|123`) |

Po zapisaniu zmiennych wdróż stronę ponownie, potem włącz *Ustawienia → Garmin Connect* i zapisz. Bez kompletu zmiennych (lub z adresem innym niż HTTPS) integracja jest wyłączona. Nie dodawaj tych zmiennych do Deploy Previews.

Na Railway: Serverless włączony, jedna replika, wolumen na tokeny, bez monitoringu typu „uptime ping”. `ALLOWED_ORIGINS` nie ma tu znaczenia, bo wywołuje serwer, nie przeglądarka.

### Działanie

* Pole „Wyślij trening do Garmin Connect” w podsumowaniu (wybór pamiętany na urządzeniu) i przycisk przy treningu w historii.
* „Brak konfiguracji” w aplikacji: powód jest w Netlify → *Logs → Functions → get-or-create-user-data* (wpis `[garmin] Brak konfiguracji`). Po zmianie zmiennych trzeba wdrożyć stronę ponownie.
* `netlify/functions/garmin-upload.js` sprawdza token Auth0, właściciela i własność sesji, buduje plik z rekordu w bazie, budzi serwis (`GET /health`, do 20 s) i wysyła jeden `POST /upload` (do 30 s). Bez crona, kolejki i healthchecków w tle.
* Stan w `training_sessions.session_data.garmin`: brak, `sending`, `sent`, `error`, `unknown`. Bez migracji bazy.
* `unknown` (np. timeout po wysłaniu pliku) nie jest ponawiany automatycznie. Ponowienie wymaga potwierdzenia po sprawdzeniu w Garmin Connect.

### Co trafia do Garmin

* **Plik FIT** (sport „training”, podtyp „strength training”): nazwa, początek, czas całkowity i netto oraz wykonane serie (powtórzenia, czas, godzina). Odpowiednik z katalogu Garmina bierze się z kolumn `exercises.garmin_category` i `garmin_exercise` (lista: `db/garmin-mapowanie-cwiczen.csv`, skrypt: `db/2026-12-garmin-mapowanie.sql`); bez wpisu seria jest „nieznana”. Dla nowego ćwiczenia ustawia się je w Atlasie, w sekcji „Wideo, animacja, Garmin”. Godziny serii zapisują się od wersji 5.8.0. Garmin odrzuca serie bez godzin, więc dla starszych treningów godziny są szacowane: serie rozkładane są po kolei na czas treningu.
* **Opis aktywności:** pełne nazwy ćwiczeń z seriami. Mikroserwis ustawia go razem z nazwą po przyjęciu pliku; starsza wersja mikroserwisu pomija oba pola, a aplikacja pokazuje „Wysłano (…) bez opisu”.
* Nazwy protokołów (zawierają części ciała) są zastępowane przez „Trening ExerciseApp”. Nie ma GPS, tętna, kalorii, ocen, bólu ani notatek. Nazwy ćwiczeń mogą jednak wskazywać na dolegliwości.

Garmin nie dokumentuje importu wgranych plików, więc wygląd serii trzeba sprawdzić na prawdziwym treningu.

---

## 🚀 Instalacja i Uruchomienie

### Wymagania
*   Node.js v18+
*   Konto Netlify.
*   Baza PostgreSQL (np. Neon).
*   Konto Auth0.

### Setup
1.  Sklonuj repozytorium.
2.  Zainstaluj zależności:
    ```bash
    npm install
    ```
3.  Utwórz plik `.env` z kluczami:
    ```env
    NETLIFY_DATABASE_URL=postgres://...
    AUTH0_ISSUER_BASE_URL=...
    AUTH0_AUDIENCE=...
    URL=http://localhost:8888
    # opcjonalnie, patrz „Integracja z Garmin Connect”
    GARMIN_UPLOADER_URL=https://...
    GARMIN_UPLOADER_API_KEY=...
    GARMIN_OWNER_USER_ID=auth0|...
    ```

4.  Uruchom lokalnie:
    ```bash
    npx netlify-cli dev
    ```

Aplikacja dostępna pod: `http://localhost:8888`

---
## 🚀 Dobór ćwiczeń

Ćwiczenia losuje serwer (`generate-plan/engine.js` i `generate-plan/session-structure.js`); `workoutMixer.js` obsługuje tylko ręczną wymianę. Najpierw działają reguły bezpieczeństwa, potem układ sesji (tułów, nogi, obszar bólu), dopiero na końcu preferencje: „lubię” podnosi wagę do x1,5, „nie lubię” obniża ją do x0,2. Szczegóły: [`docs/dobor-cwiczen.md`](docs/dobor-cwiczen.md).

---

### Virtual Physio – generator dynamicznych planów

Generator buduje tygodniowy plan ćwiczeń na podstawie danych z ankiety kliniczno‑treningowej użytkownika. Logika działa w kilku krokach.

#### 1. Wejście

Generator przyjmuje strukturę `wizardData` zawierającą m.in.:

* profil bólu:

  * `pain_intensity`, `daily_impact`,
  * `pain_character` (np. dull, sharp, burning, radiating),
  * `pain_locations` (np. lumbar_general, sciatica),
  * `trigger_movements`, `relief_movements`,
* diagnozy medyczne (`medical_diagnosis`),
* tryb pracy (`work_type`),
* hobby (`hobby`),
* priorytety treningowe (`primary_goal`, `secondary_goals`, `session_component_weights`),
  * `secondary_goals` są opcjonalne i działają jako lekkie, niekliniczne nudges rankingowe (bez wpływu na guardrails bezpieczeństwa),
* liczba sesji w tygodniu (`sessions_per_week`) i docelowy czas sesji (`target_session_duration_min`),
* dostępny sprzęt (`equipment_available`),
* doświadczenie treningowe (`exercise_experience`),
* ograniczenia fizyczne (`physical_restrictions`),
* flaga `can_generate_plan`.

Generator uruchamia się wyłącznie, gdy `can_generate_plan === true`.

#### 2. Dane z bazy ćwiczeń

Z bazy `exercises` pobierana jest pełna lista ćwiczeń, wraz z:

* `category_id`, `difficulty_level`,
* `max_recommended_reps`, `max_recommended_duration`, `default_tempo`,
* `pain_relief_zones`,
* `equipment`,
* `is_unilateral`,
* dodatkowymi polami biomechanicznymi:

  * `primary_plane` (flexion / extension / rotation / lateral_flexion / multi),
  * `position` (standing / sitting / kneeling / quadruped / supine / prone).

Dodatkowo uwzględniana jest czarna lista ćwiczeń konkretnego użytkownika (`user_exercise_blacklist`).

#### 3. Analiza wzorców ruchowych i ciężkości stanu

Na podstawie `trigger_movements` i `relief_movements` określany jest wzorzec tolerancji kręgosłupa:

* `flexion_intolerant`,
* `extension_intolerant`,
* `neutral`.

Na podstawie natężenia bólu i wpływu na funkcjonowanie wyliczany jest `severityScore`, z korektą dla bólu ostrego/promieniującego. Ten wynik decyduje o:

* fladze `isSevere`,
* maksymalnym dopuszczalnym poziomie trudności ćwiczeń (`difficultyCap`), z uwzględnieniem doświadczenia użytkownika i charakteru bólu.

#### 4. Ważenie kategorii ćwiczeń

Generator buduje wektor wag kategorii (`weights`) wychodząc od neutralnych wartości i modyfikując je na podstawie:

* diagnoz medycznych (np. scoliosis, disc_herniation, stenosis, piriformis),
* typu pracy,
* hobby (np. bieganie, rower, siłownia),
* priorytetów użytkownika (`session_component_weights`) oraz `secondary_goals` jako miękkich, nieklinicznych nudge'ów (mobilność/postawa/energia/siła).

Wagi określają, które kategorie (np. core_anti_extension, core_anti_rotation, glute_activation, hip_mobility, nerve_flossing, breathing) będą preferowane przy budowaniu sesji.

#### 5. Filtracja kandydatów z bazy ćwiczeń

Z listy wszystkich ćwiczeń tworzona jest lista kandydatów, spełniających jednocześnie:

1. brak na czarnej liście użytkownika,
2. dostępny sprzęt,
3. poziom trudności ≤ `difficultyCap`,
4. brak naruszenia ograniczeń fizycznych (`no_kneeling`, `no_twisting`, `no_floor_sitting`) w oparciu o:

   * `primary_plane`,
   * `position`,
5. zgodność z wzorcem tolerancji (`flexion_intolerant` / `extension_intolerant`) w oparciu o:

   * `primary_plane`,
   * `pain_relief_zones`,
6. w trybie ostrym (`isSevere === true`) – dopasowanie strefy ulgi bólu (`pain_relief_zones`) do lokalizacji bólu.

Jeżeli po tym etapie liczba kandydatów jest zbyt mała, uruchamiany jest fallback, który luzuje jedynie poziom trudności, pozostawiając wszystkie ograniczenia kliniczne (sprzęt, restrykcje pozycji/ruchu, wzorzec tolerancji, tryb ostry).

#### 6. Budowa tygodniowego planu

Generator tworzy strukturę `weeklyPlan` z `sessions_per_week` sesjami. Każda sesja składa się z trzech części:

1. **Rozgrzewka (`warmup`)**

   * ćwiczenia oddechowe/relaksacyjne (kategorie `breathing`, `breathing_control`, `muscle_relaxation`),
   * 1–2 ćwiczenia mobilności kręgosłupa (`spine_mobility`), w liczbie zależnej od wagi tej kategorii.

2. **Część główna (`main`)**

   * opcjonalne ćwiczenie `nerve_flossing` przy wysokiej wadze tej kategorii,
   * ćwiczenia core z kategorii `core_anti_extension`, `core_anti_rotation`, `core_anti_flexion` w kolejności wynikającej z wektora wag,
   * ćwiczenia aktywacji pośladków (`glute_activation`) przy odpowiednio wysokiej wadze.

   Generator ogranicza maksymalną liczbę sesji w tygodniu, w których to samo ćwiczenie może pojawić się w części głównej, aby uniknąć nadmiernej powtarzalności.

3. **Schłodzenie (`cooldown`)**

   * ćwiczenia mobilności bioder (`hip_mobility`) zależnie od wagi tej kategorii,
   * ćwiczenia oddechowe/relaksacyjne.

Dobór konkretnych ćwiczeń odbywa się przez funkcję losującą z ograniczeniami:

* brak powtórzeń tego samego ćwiczenia w obrębie jednej sesji,
* ograniczona liczba powtórzeń ćwiczenia w częściach głównych w skali całego tygodnia.

#### 7. Dobór objętości (serie, powtórzenia / czas)

Dla każdej sesji wyliczany jest `loadFactor`, który zależy od:

* ciężkości stanu (`severityScore`),
* doświadczenia treningowego (`exercise_experience`),
* liczby sesji w tygodniu (`sessions_per_week`).

Na tej podstawie:

* ustalana jest liczba serii w rozgrzewce, części głównej i schłodzeniu, z osobnym traktowaniem ćwiczeń unilateralnych,
* wyliczana jest docelowa liczba powtórzeń lub czas pracy (w sekundach) w oparciu o:

  * `max_recommended_reps`,
  * `max_recommended_duration`,
  * poziom trudności ćwiczenia.

#### 8. Optymalizacja czasu trwania sesji

Dla każdej sesji:

1. Szacowany jest czas trwania na podstawie:

   * liczby serii i powtórzeń,
   * szacowanego czasu pojedynczego powtórzenia,
   * stałych wartości odpoczynku pomiędzy seriami i ćwiczeniami.
2. Jeżeli czas znacząco przekracza cel:

   * najpierw redukowana jest liczba ćwiczeń w części głównej (usuwane są ostatnie ćwiczenia),
   * następnie – w razie potrzeby – redukowana jest liczba serii i/lub powtórzeń/czas pracy.

#### 9. Zapis planu

Gotowy plan tygodniowy jest „sanityzowany" – w sesjach zapisywane są tylko:

* `exerciseId`,
* `sets`,
* `reps_or_time`,
* `equipment` (w formie tekstowej).

Struktura jest zapisywana w `user_settings.settings.dynamicPlanData` jako aktualny plan dynamiczny użytkownika.

## 🧠 Logika Bio-Protocol Generator

Nowy moduł `protocolGenerator.js` działa całkowicie po stronie klienta, zapewniając natychmiastową reakcję interfejsu.

### 1. Wejście (Input)
Generator przyjmuje obiekt konfiguracyjny:
*   `mode`: `'booster'` | `'burn'` | `'flow'` | `'calm'` | `'reset'`
*   `focusZone`: np. `'cervical'`, `'core'`, `'office'`
*   `durationMin`: Czas całkowity (np. 5 min)
*   `userContext`: Dostępny sprzęt, czarna lista.

### 2. Selekcja Kandydatów
*   Wszystkie tryby używają tych samych reguł bezpieczeństwa co plan (`shared/clinical-core`). Gdy nic nie pasuje, użytkownik dostaje komunikat.
*   Dla trybu **Booster**: Szuka ćwiczeń z kategorii biomechanicznej (np. `core_anti_rotation`) i sortuje je według `Affinity Score` (ulubione ćwiczenia użytkownika mają priorytet).

### 3. Time-Boxing (Dopychanie Czasu)
Algorytm buduje linię czasu (Timeline):
1.  Pobiera kandydata z puli.
2.  Dodaje czas pracy (np. 40s dla Booster) + czas przejścia (15s).
3.  Sprawdza, czy `aktualnyCzas + nowyBlok <= durationMin`.
4.  Powtarza proces aż do wypełnienia zadanego okna czasowego.

### 4. Wyjście (Output)
Zwraca obiekt sesji kompatybilny z `training.js`, ale ze spłaszczoną strukturą (`flatExercises` gotowe do odtworzenia), co pomija etap standardowej hydracji planu dziennego.
