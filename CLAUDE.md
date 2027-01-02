# ExerciseApp

Prywatna PWA treningowo-rehabilitacyjna (pacjent = właściciel). Vanilla JS (ES modules) bez bundlera, funkcje Netlify (CommonJS), Postgres (Neon), Auth0.

## Oszczędzanie tokenów

- Zacznij od mapy poniżej i `grep -n`. Czytaj tylko potrzebne fragmenty (`sed -n 'a,bp'`), nie całe pliki.
- Nie czytaj w całości: `package-lock.json`, `db/*.sql` (ok. 30 tys. linii eksportów), `README.md` (ok. 640 linii; szukaj nagłówków `^## `), `tests/fixtures/`, `icons/`.
- Długie wyjścia przekieruj do pliku i pokaż tylko wynik:
  `npm test >/tmp/t.log 2>&1; echo $?; grep -E "^not ok|^# (pass|fail) " /tmp/t.log`
- Nie uruchamiaj subagentów ani workflow do zadań, które załatwi kilka wywołań narzędzi.
- Odpowiadaj zwięźle: wynik, co zweryfikowano, co zostało. Bez wklejania diffów i logów.

## Mapa

| Temat | Gdzie |
|---|---|
| Start, routing, zdarzenia | `app.js` |
| Stan i komunikacja z API | `state.js`, `dataStore.js`, `*Store.js`, `apiClient.js` |
| Ekrany | `ui/screens/`, wspólne: `ui/`, style: `css/` |
| Przebieg treningu | `training.js`, `training/`, `timer.js`, `sessionRecovery.js` |
| Atlas ćwiczeń | `ui/screens/library.js`, `libraryFilters.js` (grupy, filtry), `libraryCard.js` (wiersz, karta), `css/atlas.css` |
| Edycja bazy ćwiczeń (właściciel) | `ui/screens/exerciseEditor.js`, `exerciseAdminStore.js`, `netlify/functions/manage-exercise.js`, `_exercise-record.js`, `_owner.js`, pola: `shared/exercise-dictionary.js` |
| Generator planu | `netlify/functions/generate-plan.js`, `generate-plan/` |
| Zapis sesji | `netlify/functions/save-session.js`, `save-session/` |
| Reguły kliniczne | `netlify/functions/_*.js`, `shared/clinical-core/`, `clinicalEngine.js`, `safetyGate.js` |
| Limity dawki | reguły: `shared/dose-limits-core.js`, serwer: `_dose-limits.js`, `_plan-patch.js`, `save-session/limits-service.js`, telefon: `doseLimits.js`, opis: `docs/plan-limity-dawki.md` |
| Telewizor (Google Cast) | `cast.js`, `receiver/` |
| Garmin Connect | `netlify/functions/garmin-upload.js`, `_garmin-client.js`, `_fit-activity.js`, `ui/garminSync.js`, `shared/garmin-sync.mjs` |
| Testy | `tests/test_*.js` (uruchamia `tests/run.js`) |

## Sprawdzenie zmian

- `npm ci --ignore-scripts`, potem `npm run test:ci` (testy, lint, smoke). Loguj do pliku jak wyżej.
- Testy równoczesnych transakcji (`tests/test_concurrent_deletion.postgres.v2.js`) kasują schemat `public`, więc wymagają osobnej, lokalnej bazy o nazwie `exerciseapp_test` w `TEST_POSTGRES_URL`; bez niej są pomijane. W GitHub Actions działają zawsze.
- ESLint sprawdza `no-unused-vars` i `no-undef` w całym repo. Nie wykryje nieużywanych eksportów, klas CSS ani złej liczby argumentów, więc po usuwaniu kodu sprawdź odwołania `grep`-em.
- Klasy CSS i klucze `dom.js` bywają składane dynamicznie (np. `shield-score ${status}`, `screens[nazwa]`), więc brak trafienia w `grep` nie dowodzi, że są martwe.

## Pułapki

- Po zmianie plików frontendu podbij wersję w `service-worker.js` (`APP_VERSION`) i `package.json` (`npm version X --no-git-tag-version`). Inaczej telefon dostanie stare pliki z cache.
- Produkcja: `https://virtuphysio.netlify.app`. Stara nazwa `excercise-app.netlify.app` w `auth.js` i `netlify.toml` to tylko identyfikator API w Auth0, nie zmieniać.
- Adres odbiornika TV jest zapisany w Google Cast Developer Console, nie w repo.
- Integracja ze Stravą została usunięta celowo (API wymaga płatnego konta). Tabela `user_integrations` zostaje dla usuwania danych konta.
- Garmin: jedno konto właściciela. Nie wysyłaj testowych aktywności na produkcję i nie dodawaj healthchecków w tle (Railway Serverless musi zasypiać).
