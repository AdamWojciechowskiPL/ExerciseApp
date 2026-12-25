# Aplikacja a rozporządzenie o wyrobach medycznych (MDR 2017/745)

Notatka robocza do rozmowy ze specjalistą MDR. Nie jest opinią prawną.

## Wniosek

Aplikacja najprawdopodobniej jest wyrobem medycznym. Usunięcie SOS i słowa „terapia” tego nie zmienia, bo o kwalifikacji decyduje przeznaczenie, a główną funkcją pozostaje pomoc w bólu pleców. Zastrzeżenie „charakter wyłącznie informacyjny” w regulaminie nie wystarcza, gdy aplikacja dobiera ćwiczenia do objawów i rozpoznań.

**Do czasu opinii: dostęp tylko dla właściciela i zaproszonych osób. Bez reklamy, sprzedaży i publicznej rejestracji.** Samo ograniczenie dostępu też wymaga potwierdzenia przez specjalistę.

## Co robi aplikacja

| Funkcja | Dlaczego ma znaczenie |
|---|---|
| Pyta o ból, rozpoznania i choroby | dane o zdrowiu konkretnej osoby |
| Dobiera lub blokuje ćwiczenia według tych odpowiedzi | oprogramowanie wpływa na postępowanie przy dolegliwości |
| Zmienia obciążenie po nasileniu bólu | monitorowanie i reakcja na stan |
| Wstrzymuje plan i zaleca kontakt z lekarzem lub 112 | ocena pilności objawów |

## Klasyfikacja

Reguła 11 obejmuje oprogramowanie dostarczające informacji do decyzji diagnostycznych lub terapeutycznych. Co do zasady jest to klasa IIa, a wyższa, gdy błąd może poważnie zaszkodzić. Klasa IIa wymaga jednostki notyfikowanej. Ocena pilności objawów alarmowych może przemawiać za klasą wyższą; to pierwsze pytanie do specjalisty.

Źródło: [MDCG 2019-11 rev. 1 (czerwiec 2025)](https://health.ec.europa.eu/document/download/b45335c5-1679-4c71-a91c-fc7a4d37f12b_en).

## Pytania do specjalisty

1. Czy przy obecnym przeznaczeniu aplikacja jest wyrobem medycznym i jakiej klasy?
2. Czy blokada przy objawach alarmowych podnosi klasę?
3. Czy udostępnienie zaproszonym osobom, bezpłatnie, jest wprowadzeniem do obrotu lub oddaniem do używania?
4. Jaki opis przeznaczenia byłby dopuszczalny dla wersji bez rozpoznań, dotyczącej ogólnej sprawności?
5. Co trzeba mieć na start: system jakości, analiza ryzyka (ISO 14971), cykl życia oprogramowania (IEC 62304), ocena kliniczna?
6. Kto może zatwierdzać reguły kliniczne i jak to dokumentować?

## Co już jest w repozytorium

- reguły w jednym miejscu: `shared/clinical-core/`,
- testy bezpieczeństwa na pełnej bazie ćwiczeń: `tests/test_clinical_plan_safety.v2.js`,
- projekt reguł z miejscem na podpis: `docs/reguly-rozpoznan-projekt.md`,
- historia zmian danych: `db/`.

Brakuje: systemu jakości, analizy ryzyka, oceny klinicznej, nadzoru po udostępnieniu i osoby odpowiedzialnej za zgodność.

## RODO

- Nowe konta udzielają wyraźnej zgody na dane o zdrowiu; zapisuje się data i wersja.
- **Dotychczasowe konta takiej zgody nie mają**, dopóki nie wypełnią ankiety ponownie. To luka do omówienia z prawnikiem.
- Zmiany w `privacy.html` i `terms.html` są szkicem. Prawnik powinien je sprawdzić przed wdrożeniem.
- Do rozważenia: ocena skutków dla ochrony danych (DPIA).
