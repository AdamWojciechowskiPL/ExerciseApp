# Audyt nieużywanego kodu (31.12.2026)

Aktualizacja po porządkach (wersja 5.8.1). Pierwotna lista jest w historii pliku.

Metoda: ESLint (`no-unused-vars`, `no-undef`) puszczony jednorazowo na całym kodzie, graf importów od punktów wejścia (`app.js`, `service-worker.js`, funkcje, `receiver/`), wyszukiwanie odwołań do endpointów, klas CSS, ikon i zależności, potem ręczna weryfikacja trafień.

Ograniczenia: analiza statyczna. Nie sprawdzałem bazy ani logów produkcji, więc nie wiem, czy coś spoza aplikacji woła endpointy.

## Zrobione

* Usunięte pliki: `assistantEngine.js`, `_crypto-helper.js`, `get-exercise-mastery.js`, `icons/logo.png`, `deno.lock`.
* `phase-catalog.js` przemianowany na `_phase-catalog.js`.
* Usunięty martwy kod: odtwarzanie wideo na TV (`cast.js`, `receiver/`), `getAlternative` i jego pomocnicy, placeholder w `_amps-engine.js`, `sessionParams`, `masteryStats`, puste pola odpowiedzi, ikona `icon-sliders`, nieużywane importy i style.
* Test bezpieczeństwa zamiany sprawdza teraz `workoutMixer.listAlternatives`, czyli filtr, którego używa okno zamiany.
* Zależności: bez `dotenv`, `pg`, `jose`, `netlify-cli`, `stylelint-config-standard` (1663 → 212 pakietów).
* ESLint (`no-unused-vars`, `no-undef`) obejmuje całe repozytorium.

## Błędy pierwotnego audytu

Dwie pozycje były używane i **zostały**:

* `screens.library` w `dom.js`: `navigateTo('library')` sięga po nią przez `screens[nazwa]`.
* `.shield-score.vulnerable`: klasa powstaje ze statusu `Vulnerable` z serwera.

## Zostaje do decyzji właściciela

1. **„Nie lubię” jest nieodwracalne w interfejsie.** `settingsStore.removeFromBlacklist` i gałąź `DELETE` w `manage-blacklist` czekają na przycisk w Atlasie albo na usunięcie.
2. `patch-session-feedback`: aplikacja go nie woła, ale ma testy i logikę blokady bezpieczeństwa.
3. `settings.painZones`, `equipment`, `schedule` nie są martwe: czyta je serwer.

Nietknięte, bo kosmetyczne: przypisania nadpisywane przed odczytem (`no-useless-assignment`) i zbędne `export`.
