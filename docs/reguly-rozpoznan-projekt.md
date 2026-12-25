# Projekt reguł dla ukrytych rozpoznań

**Status: projekt, niezatwierdzony.** Kod go nie używa. Osiem rozpoznań zniknęło z ankiety do czasu podpisu fizjoterapeuty. Do tego czasu użytkownik wybiera „Inne rozpoznanie”, dostaje zalecenie konsultacji, a plan powstaje na podstawie objawów.

Kolumna „Podstawa” mówi, skąd pochodzi propozycja:

- **badanie**: wprost z podanego źródła,
- **ostrożność**: wniosek autora projektu bez bezpośredniego dowodu; tu decyzja fizjoterapeuty jest najważniejsza.

Źródła czytano jako abstrakty lub fragmenty, chyba że zaznaczono inaczej. Przed podpisem trzeba sięgnąć do pełnych tekstów.

## Plecy

### Stenoza kanału lędźwiowego (`stenosis`)

| Propozycja | Podstawa | Decyzja |
|---|---|---|
| Blokować ćwiczenia z obciążonym wyprostem lędźwi od pierwszego dnia | ostrożność: objawy chromania neurogennego zwykle rosną w wyproście | ☐ tak ☐ nie ☐ inaczej: |
| Dopuszczać ruch w kierunku zgięcia, jeżeli użytkownik nie zgłasza, że nasila ból | ostrożność | ☐ |
| Częściej wybierać ćwiczenia w siadzie i leżeniu; marsz w krótkich odcinkach | ostrożność | ☐ |
| Program łączony (ćwiczenia, edukacja, terapia manualna u specjalisty) zamiast samych ćwiczeń z aplikacji | badanie [1] | ☐ |
| Pytać o zasięg chodu i ulgę po siadaniu | ostrożność | ☐ |

### Zespół stawów międzykręgowych (`facet_syndrome`)

| Propozycja | Podstawa | Decyzja |
|---|---|---|
| Nie tworzyć osobnych reguł; prowadzić jak ból pleców według kierunku, który nasila objawy | ostrożność: związek zmian w obrazowaniu z bólem jest słaby, a rozpoznanie sporne [2] | ☐ |
| Blokować obciążony wyprost z rotacją, jeżeli użytkownik zgłasza oba ruchy jako nasilające | ostrożność; kod już to robi | ☐ |

### Zespół mięśnia gruszkowatego (`piriformis`)

| Propozycja | Podstawa | Decyzja |
|---|---|---|
| Prowadzić jak rwę kulszową, z tymi samymi pytaniami o objawy alarmowe | badanie [3]: przegląd nie wskazuje najlepszej metody zachowawczej i odsyła do zaleceń dla bólu pleców i rwy | ☐ |
| Rozciąganie pośladka tylko wtedy, gdy nie nasila bólu ani mrowienia w nodze | ostrożność | ☐ |

### Skolioza (`scoliosis`)

| Propozycja | Podstawa | Decyzja |
|---|---|---|
| Nie obiecywać korekcji skrzywienia; plan dotyczy sprawności i bólu | badanie [4]: zalecenia SOSORT 2016 dotyczą okresu wzrostu, a nie dorosłych | ☐ |
| Dorosły bez objawów neurologicznych: reguły jak dla bólu pleców | ostrożność | ☐ |
| Po operacji kręgosłupa: brak planu bez zgody lekarza | ostrożność | ☐ |

### Kręgozmyk i przepuklina: przegląd obowiązujących reguł

Te rozpoznania zostały w ankiecie, bo mają reguły. Wymagają jednak potwierdzenia.

| Obecna reguła lub propozycja | Podstawa | Decyzja |
|---|---|---|
| Kręgozmyk: blokada dużego obciążenia kręgosłupa (jest w kodzie) | ostrożność | ☐ |
| Kręgozmyk: dodatkowo blokować obciążony wyprost do czasu oceny stabilności | ostrożność; przegląd z 2021 r. proponuje podział na stabilny i niestabilny [5] | ☐ |
| Kręgozmyk: pierwszeństwo dla stabilizacji i wzmacniania | badanie [6]: tylko trzy próby, wnioski słabe | ☐ |
| Przepuklina: blokada dużego obciążenia kręgosłupa i skoków (jest w kodzie) | ostrożność | ☐ |

## Kolano

### Kolano skoczka (`jumpers_knee`)

| Propozycja | Podstawa | Decyzja |
|---|---|---|
| Etapy: izometria → wolne ćwiczenia siłowe → skoki; przejście przy bólu do ustalonego progu | badanie [7] | ☐ próg: |
| Blokada skoków i skoków jednonóż do końca etapu siłowego | badanie [7] | ☐ |

### Więzadła ACL, MCL, LCL (`acl_rehab`, `mcl_rehab`, `lcl_rehab`)

| Propozycja | Podstawa | Decyzja |
|---|---|---|
| Obowiązkowe pytania: operacja (tak/nie), data urazu lub operacji, zalecone ograniczenia, orteza | badanie [8] dla ACL: przejście między etapami zależy od kryteriów, nie tylko od czasu | ☐ |
| Pierwsze 12 tygodni po operacji: brak planu bez zgody operatora lub fizjoterapeuty (jest w kodzie) | ostrożność | ☐ |
| MCL i LCL: progresja według stopnia uszkodzenia i kryteriów | badanie słabe: protokoły ośrodków, a dla izolowanego LCL głównie opisy przypadków [9] | ☐ |
| Zmiany kierunku, wykroki wielokierunkowe i skoki po spełnieniu kryteriów siły | badanie [8] dla ACL | ☐ kryteria: |

## Wartości przyjęte w kodzie, też do zatwierdzenia

| Wartość | Gdzie | Decyzja |
|---|---|---|
| Przy silnym bólu i po czerwonym statusie sesja do 20 minut | `generate-plan/engine.js` | ☐ |
| Ból 8/10 i większy: brak treningu tego dnia | `ui/painCheck.js` | ☐ |
| Ból 4–5/10: do 80% czasu protokołu; 6–7/10: do 60% | `ui/screens/training.js` | ☐ |
| Ból w trakcie powyżej 5/10: status żółty; powyżej 7/10: czerwony | `_pain-monitoring.js` | ☐ |
| Zniesienie blokady kierunku i przejście etapu po 3 kolejnych dobrych sesjach | `shared/clinical-core`, `_phase-manager.js` | ☐ |
| Bark: ból od 4/10 blokuje średnie i duże obciążenie nad głową | `shared/clinical-core` | ☐ |
| Osteoporoza i długie leczenie sterydami: blokada także skłonów bocznych (ostrożność) | `shared/clinical-core` | ☐ |
| „Koci grzbiet” blokowany osobom, którym szkodzi zginanie albo odchylanie, bo łączy oba ruchy | `shared/clinical-core` | ☐ |
| Puste pole bezpieczeństwa w bazie: ćwiczenie niedostępne dla osób, których to ryzyko dotyczy | `shared/clinical-core` | ☐ |

**Pytanie otwarte:** aplikacja nie ocenia ryzyka upadku. Czy osobom z osteoporozą lub w wieku 65+ blokować stanie na jednej nodze bez podparcia i deskę balansową, czy tylko wymagać podparcia?

**Do decyzji lekarza:** poziomy pilności objawów alarmowych w `shared/clinical-core/triage.js`.

## Podpis

Zatwierdzam reguły zaznaczone „tak”.

Imię i nazwisko, zawód, nr prawa wykonywania zawodu: ______________________  Data: ____________

## Źródła

1. Ammendolia C. i in. BMJ Open 2022;12(1):e057724. <https://doi.org/10.1136/bmjopen-2021-057724>
2. Cohen S.P. i in. Reg Anesth Pain Med 2020;45:424–467. <https://pmc.ncbi.nlm.nih.gov/articles/PMC7362874>
3. Przegląd leczenia zachowawczego i operacyjnego zespołu głębokiego pośladka. <https://pure.unic.ac.cy/en/publications/a-systematic-review-of-conservative-and-surgical-treatments-for-d/>
4. SOSORT 2016. <https://pmc.ncbi.nlm.nih.gov/articles/PMC5795289/>
5. Lumbar spondylolisthesis: state of the art on assessment and conservative treatment. Arch Physiother 2021. <https://pmc.ncbi.nlm.nih.gov/articles/PMC8351422/>
6. Przegląd prób dla kręgozmyku niskiego stopnia. <https://pmc.ncbi.nlm.nih.gov/articles/PMC3658408/>
7. Breda S.J. i in. BJSM 2021;55(9):501. <https://doi.org/10.1136/bjsports-2020-103403>
8. van Melick N. i in. BJSM 2016;50:1506–1515. <https://doi.org/10.1136/bjsports-2015-095898>
9. Przykładowy protokół MCL (Sanford Health): <https://www.sanfordhealth.org/-/media/org/files/medical-professionals/resources-and-education/isolated-mcl-sprain.pdf>; LCL: wniosek z przeglądu wyników wyszukiwania, bez pełnego tekstu.
