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
| Generator planu | `netlify/functions/generate-plan.js`, `generate-plan/` |
| Zapis sesji | `netlify/functions/save-session.js`, `save-session/` |
| Reguły kliniczne | `netlify/functions/_*.js`, `shared/clinical-core/`, `clinicalEngine.js`, `safetyGate.js` |
| Telewizor (Google Cast) | `cast.js`, `receiver/` |
| Testy | `tests/test_*.js` (uruchamia `tests/run.js`) |

## Sprawdzenie zmian

- `npm ci --ignore-scripts`, potem `npm run test:ci` (testy, lint, smoke). Loguj do pliku jak wyżej.
- ESLint ma reguły tylko dla `shared/` i `tests/smoke/`. W pozostałym kodzie nie wykryje nieistniejących nazw, więc po usuwaniu kodu sprawdź odwołania `grep`-em.

## Pułapki

- Po zmianie plików frontendu podbij wersję w `service-worker.js` (`APP_VERSION`) i `package.json` (`npm version X --no-git-tag-version`). Inaczej telefon dostanie stare pliki z cache.
- Produkcja: `https://virtuphysio.netlify.app`. Stara nazwa `excercise-app.netlify.app` w `auth.js` i `netlify.toml` to tylko identyfikator API w Auth0, nie zmieniać.
- Adres odbiornika TV jest zapisany w Google Cast Developer Console, nie w repo.
- Integracja ze Stravą została usunięta celowo (API wymaga płatnego konta). Tabela `user_integrations` zostaje dla usuwania danych konta.
