# Audyt nieużywanego kodu (31.12.2026)

Stan gałęzi `claude/busy-davinci-v6p2dg`. **Niczego nie usunięto.**

Metoda: ESLint (`no-unused-vars`, `no-undef`) puszczony jednorazowo na całym kodzie, graf importów od punktów wejścia (`app.js`, `service-worker.js`, funkcje, `receiver/`), wyszukiwanie odwołań do endpointów, klas CSS, ikon i zależności, potem ręczna weryfikacja trafień.

Ograniczenia: analiza statyczna. Nie sprawdzałem bazy ani logów produkcji, więc nie wiem, czy coś spoza aplikacji woła endpointy.

## Najpierw to, co jest problemem, a nie tylko bałaganem

1. **Test bezpieczeństwa sprawdza martwy kod.** `tests/test_frontend_safety.v2.js` („manual swap offers a safe exercise”) testuje `workoutMixer.getAlternative`, którego aplikacja nie wywołuje. Prawdziwa zamiana to `renderSwapModal` (`ui/modals.js:58`). Ma filtr `checkExerciseAvailability`, ale żaden z tych testów go nie pilnuje.
2. **„Nie lubię” jest nieodwracalne w interfejsie.** `settingsStore.removeFromBlacklist` nie ma żadnego wywołania, więc gałąź `DELETE` w `manage-blacklist` jest nieosiągalna. To raczej brakująca funkcja niż kod do usunięcia.
3. **Przyczyna bałaganu:** ESLint obejmuje tylko `shared/` i `tests/smoke/`.

## Całe pliki

| Plik | Rozmiar | Uzasadnienie | Zalecenie |
| --- | --- | --- | --- |
| `assistantEngine.js` | 48 linii | nikt nie importuje | usunąć (i wpis w README) |
| `netlify/functions/_crypto-helper.js` | 69 linii | pozostałość po Stravie (PR #87) | usunąć razem z `ENCRYPTION_SECRET_KEY` w README i Netlify |
| `icons/logo.png` | 253 KB | brak odwołań, a jest publikowany | usunąć |
| `deno.lock` | – | dotyczy Edge Functions, których w repo nie ma | prawdopodobnie zbędny |

## Endpointy bez wywołania z aplikacji

| Endpoint | Uwagi | Zalecenie |
| --- | --- | --- |
| `get-exercise-mastery` (110 linii) | brak wywołań; `state.masteryStats` też martwe | usunąć |
| `patch-session-feedback` (88 linii) | README: „dla starszych danych”, ale interfejs go nie woła; ma testy i logikę blokady bezpieczeństwa | decyzja właściciela; odczyt `after24h` ze starych sesji zostaje |

`phase-catalog.js` to używany moduł, tylko nazwany jak endpoint. Warto zmienić nazwę na `_phase-catalog.js`.

## Martwe funkcje i pola

| Miejsce | Co |
| --- | --- |
| `cast.js` | `sendPlayVideo`, `sendStopVideo` |
| `receiver/` | w konsekwencji obsługa `PLAY_VIDEO`, `STOP_VIDEO`, `playVideo` i ramka YouTube (`stopVideo` jest jeszcze wołane przy `SHOW_IDLE`) |
| `workoutMixer.js` | `getAlternative`, `findBestVariant`, `mergeExerciseData` (najpierw przenieść test na `renderSwapModal`) |
| `netlify/functions/_amps-engine.js` | `applyImmediatePlanAdjustmentsInMemory` zawsze zwraca `false`; wywołanie w `save-session/adaptation-service.js` |
| `state.js` | `sessionParams.timeFactor` (tylko zapisywany), `masteryStats` |
| `get-app-content`, `get-or-create-user-data` | puste pola odpowiedzi `training_plans: {}` i `stats: null` |
| `dom.js`, `icons/sprite.svg` | `screens.library`, symbol `icon-sliders` |

**Nie usuwać:** `settings.painZones`, `equipment` i `schedule` wyglądają na martwe w przeglądarce, ale korzysta z nich serwer.

## Nieużywane importy i zmienne

| Plik | Nazwy |
| --- | --- |
| `ui/screens/training.js` | `showLoader`, `hideLoader`, `getAffinityBadge`, `getIsCasting`, `sendShowIdle`, `getUserPayload` |
| `ui/wizard.js` | `navigateTo`, `showLoader`, `hideLoader` |
| `ui/templates.js` | `BADGES_CONFIG`, `formatFeedback`, `wizardData`, `uniqueId` |
| `ui/screens/library.js` | `getAffinityBadge`, `getCatIcon` |
| `workoutMixer.js` | parametry `forceShuffle`, `mustSwap` |
| `netlify/functions/_amps-engine.js` | parametry `sessionLog`, `settings` |
| `netlify/functions/_fatigue-calculator.js` | `FATIGUE_HALF_LIFE_HOURS` |
| `netlify/functions/generate-plan/engine.js` | parametr `phaseContext` (linia 1099) |
| `netlify/functions/get-exercise-mastery.js` | `parseSetCount` |

Dodatkowo około 20 przypisań nadpisywanych przed odczytem (`no-useless-assignment`, głównie `generate-plan/engine.js`). To kosmetyka. Część funkcji (np. w `app.js`) ma zbędne `export`.

## CSS bez użycia (13 klas)

* `css/global.css`: `hero-trophy-case`, `mini-trophy`, `mini-trophy-count`, `sm`, `update-content`, `update-notification`
* `css/modules.css`: `fb-icon`, `fb-text`, `feedback-container`, `feedback-option`, `set-context-badge`
* `css/dashboard.css`: `vulnerable`
* `css/training.css`: `pre-training-header`

## Zależności w `package.json`

| Pakiet | Stan |
| --- | --- |
| `dotenv`, `pg`, `jose` | brak `require`/`import` (przeglądarka bierze `jose` z CDN) |
| `stylelint-config-standard` | `.stylelintrc.json` go nie rozszerza |
| `netlify-cli` | żaden skrypt ani CI go nie woła; potrzebny tylko do lokalnego `netlify dev`, a instaluje się przy każdym `npm ci` |

## Proponowana kolejność

1. Przenieść test bezpieczeństwa na filtr z `renderSwapModal`.
2. Zdecydować o „Nie lubię”: przycisk cofania w atlasie albo usunięcie gałęzi `DELETE`.
3. Usunąć pliki, zależności, importy i CSS (niskie ryzyko, osobny PR).
4. Włączyć `no-unused-vars` i `no-undef` dla całego repo, żeby problem nie wracał.
