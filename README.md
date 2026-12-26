# Transplan

Planowanie sieci komunikacji miejskiej w Krakowie.

[Plan bety](deploy/PLAN.md) · [Wdrożenie i odtwarzanie danych](deploy/README.md) · [Informacje dla użytkowników](public/informacje.html)

Strona startowa pod `/` zawiera uproszczony schemat wybranych linii z projektu bazowego.
Edytor otwiera się pod `/edytor.html`. Linki w formacie `/?network=…` prowadzą wprost
do edytora. Oba wejścia są częścią jednego buildu Vite. Gdy używasz zewnętrznego proxy,
przekazuj zapytania z parametrem network do Node bez usuwania parametrów.

## Uruchomienie

Wymagany Node.js 22.12+. Wersja użyta do weryfikacji: 22.23.4 (plik `.nvmrc`).

```sh
npm ci
npm run dev
```

Serwer deweloperski i `npm run preview` obsługują również API udostępniania.

Produkcja:

```sh
npm run build
npm start
```

Serwer obsługuje aplikację i API na `127.0.0.1:3000`. Do nasłuchu na innych interfejsach ustaw `HOST` (np. `0.0.0.0` w kontenerze). Konfiguracja: `PORT`, `HOST`
oraz `TRANSPLAN_DATA_DIR` (domyślnie `data/networks`, względem katalogu uruchomienia).
Katalog danych musi być zapisywalny i trwały między wdrożeniami. Przy kilku
instancjach musi być współdzielony i obsługiwać atomowe twarde dowiązania (hard links),
`mkdir` oraz atomowe zmiany nazw. Wszystkie instancje muszą używać tych samych limitów.
Blokada zapisu działa między procesami; jej odnowienie następuje co 10 s, a wygaszenie po 30 s.
Obrazy podkładu mapy przeglądarka pobiera bezpośrednio z `tile.openstreetmap.org`,
z normalnym cache HTTP zgodnym z nagłówkami OSM. Nie są proxyowane przez aplikację.
GTFS i jego archiwa nadal korzystają z trwałego cache serwera. Worker MapLibre jest osobnym,
wersjonowanym plikiem w `dist/assets`, emitowanym przez Vite razem z aplikacją.
Sam hosting statycznego `dist/` nie wystarczy: `/api/networks` wymaga serwera Node.
Torowiska, drogi i sieć piesza korzystają wyłącznie z `/overpass`, obsługiwanego
przez serwer w produkcji, development i preview. Przeglądarka nie wysyła zapytań
Overpass bezpośrednio do publicznych instancji. API przyjmuje wyłącznie JSON
`{ "kind": "tram" | "roads" | "walking" }`; query i obszar ustala serwer.
Równolegle działają najwyżej dwa pobrania na proces. Limity odpowiedzi (`OSM_LIMITS`
w `server/overpass.mjs`) mają ok. dwukrotny zapas nad pomiarem z 5.11.2026: torowiska
64 MiB, drogi 192 MiB (zmierzone 86,5 MB, 134 tys. elementów), sieć piesza 320 MiB
(161 MB, 280 tys. elementów). Cache przechowuje trzy stałe wycinki (nie tworzy wpisów
dla dowolnych query). Wycinki OSM są kompresowane i buforowane na dysku w
`data/overpass` przez 7 dni (`TRANSPLAN_OSM_CACHE_DIR` zmienia katalog); obok leży
`<klucz>.meta.json` z rodzajem wycinka i stanem ponowień. Starszy wycinek jest
dostępny od razu podczas odświeżania w tle. Wycinek poprzedniej wersji query
zostaje i jest podawany jako nieaktualny, dopóki nowy nie pobierze się poprawnie.

Serwer próbuje kolejno `overpass-api.de`, `maps.mail.ru`, `overpass.private.coffee`
i `overpass.kumi.systems`; każda instancja dostaje czas query + 120 s na transfer.
Równoległe prośby o ten sam wycinek współdzielą pobieranie. Po błędzie wszystkich
instancji serwer odczekuje 15 min, potem 30 min, 1 h… do doby. Termin jest zapisany
na dysku, więc restart serwera nie ponawia zapytania. Ręcznie pobraną odpowiedź
(np. z mirrora podczas awarii) można wgrać do cache po tej samej walidacji:

```sh
npm run -s import:osm -- walking --print-query > walking.query
curl -A 'Transplan/1.0' --data-urlencode data@walking.query -o walking.json \
  https://maps.mail.ru/osm/tools/overpass/api/interpreter
npm run import:osm -- walking walking.json
```

Przeglądarka zachowuje własny cache sieci pieszej i dróg w IndexedDB (7 dni; starsza
kopia jest używana od razu i odświeżana w tle), torowisk i przystanków w localStorage.
Drogi są zapisane jako tablice typowane (~22 MB): po wczytaniu zajmują ~74 MB
pamięci tak samo jak po pobraniu, ale odczyt nie wymaga transferu 13 MB i
parsowania 86 MB JSON (chwilowo ~300 MB). Worker ponownie wykorzystuje przygotowany graf.

Izochrony korzystają z konkretnych odjazdów generowanych z taktów, czasów
międzyprzystankowych i przesunięcia linii. W sekcji taktów można zmienić
**Przesunięcie odjazdów (min)** względem początku wybranej pory dnia i kierunku.
Domyślnie zwinięty **Generowany rozkład jazdy** ma wybór jednego stanowiska
i dnia (roboczy/weekend). Tabela godzin pokazuje wszystkie odjazdy w ciągu
całego dnia, z uwzględnieniem taktów i koordynacji poszczególnych pór.
Czasy jazdy pochodzą z projektu (GTFS lub ustawienia ręczne); import GTFS
dopasowuje do jego odjazdów edytowalne takty i przesunięcia, a do czasu pierwszej edycji linia jeździ według
prawdziwych odjazdów GTFS (patrz „Rzeczywisty rozkład”). Takty wybranej pory obowiązują przez całą podróż,
również po końcu godzinnego okna. Ukryte linie nadal kursują.

Rozkłady mają dokładność jednej minuty: przesunięcia i odjazdy wypadają zawsze
w pełnych minutach. Takt 7,5 min oznacza naprzemienne odstępy 7 i 8 minut.
Koordynacja przesuwa linie o połowę taktu zaokrągloną do pełnej minuty.

Dla 60 momentów startu, co minutę (0:30, 1:30 … 59:30) przez pierwszą godzinę wybranej pory,
szukamy najwcześniejszego dojazdu do każdego miejsca. Oczekiwanie zależy od
konkretnych godzin, więc można zdążyć lub nie zdążyć na przesiadkę. Wynik to
średnia, P90 (54. uporządkowana obserwacja), najlepszy lub najgorszy czas
spośród próbek. Statystyki są liczone osobno dla każdego miejsca i dotyczą
całych podróży. Najlepszy i najgorszy przypadek odnoszą się do próbek,
nie do wszystkich możliwych sekund startu. Dojścia i przesiadki prowadzą
po OSM między fizycznymi stanowiskami; grupowanie mapy nie daje darmowej przesiadki.

Osobna sekcja **Koordynuj z linią** tworzy bezpośrednią relację między parą
linii. Każda para ma własny najdłuższy ciąg wspólnych stanowisk, osobno w obu
kierunkach. Można połączyć 7A–7B na jednym odcinku i 7A–8 na innym, nawet gdy
wszystkie trzy linie nie mają wspólnego odcinka. Lewa lista rysuje łańcuszki
dokładnie między połączonymi parami; każdą relację można osobno odłączyć.

Dla równych taktów fazy na wejściu we wspólny odcinek różnią się o połowę taktu
(dwie linie co 10 min → wspólny takt 5 min). Gdy takty są wielokrotnościami,
rzadsza linia wpada w środek odpowiedniego odstępu częstszej. Solver uwzględnia
czas dojazdu obu linii do początku ich wspólnego odcinka i jednocześnie
spełnia relacje w całej połączonej sieci. Wybiera też odpowiedni naprzemienny
kurs, gdy kilka relacji tworzy cykl. Gdy w danej porze takty nie są swoimi
wielokrotnościami, ta relacja pozostaje nieaktywna. Sprzeczne cykle mają
jawnie oznaczony przybliżony przeplot. Różne czasy jazdy na wspólnym odcinku
mogą zmienić odstępy po drodze.

Pole przesunięcia w taktach pokazuje faktyczną fazę pierwszego stanowiska
wybranego kierunku i pory, po uwzględnieniu koordynacji. Jego zmiana przesuwa
cały rozkład tej linii oraz wszystkich linii połączonych z nią, w obu kierunkach
i wszystkich porach. Wzajemne przesunięcia i koordynacja na różnych odcinkach
pozostają zachowane. Edycja taktów i tras automatycznie przelicza przeplot.
Relacje i przesunięcia są zapisywane w projekcie, JSON i udostępnianej sieci.
Starsze grupy są nadal odczytywane i migrowane do relacji między parami.

Obliczenia wykorzystują jeden przygotowany graf pieszy, osobne czasy samego
marszu oraz przyrostowe wyszukiwanie dla kolejnych momentów startu. Worker
buforuje scenariusze dla ostatnich danych, więc ponowny wybór policzonego
scenariusza nie uruchamia symulacji od nowa.

Grubość linii na mapie korzysta z pierwiastka częstotliwości
szczytowej: `max(1,8; 1,75 × √(kursy/h))` px. To skala pośrednia między
logarytmem a proporcjonalnością do częstotliwości. Długość pojazdu dodaje
od 0 do 0,6 px, proporcjonalnie do rozmiaru w obrębie rodzaju transportu.
Najkrótszy autobus (8 m) i tramwaj (26 m) mają tę samą grubość przy tym samym
takcie. Wspólna skala dla widoku sieciowego i szczegółowego ma limit 8 px.

## Metryka jakości sieci

Produkcja domyślnie odrzuca analizy (403). Włączenie przez `TRANSPLAN_QUALITY=1` udostępnia
je wszystkim, którzy mają dostęp do API. W dev i preview są aktywne, a lokalna kopia data/reference/walking.json.gz jest wykrywana automatycznie. Konfigurację zwraca
`GET /api/network-quality/config`. Bez zamrożonego pliku panel pokazuje tylko wynik surowy.

Zamrożenie referencji z 26.11.2026 i lokalna weryfikacja całego miasta:

```sh
npm run freeze:quality
npm run build
npm run test:frozen
TRANSPLAN_FROZEN_WALKING=data/reference/walking.json.gz npm run dev
```

Skrypt przyjmuje też ścieżkę do oryginalnego archiwum gzip po `--`. Sprawdza SHA-256
projektu, przystanków, katalogu miejsc, rastra i archiwum. Zapisaną kopię trzymaj poza
odświeżanym cache. Panel pozwala przełączać analizę bieżącą i porównawczą. Zmiana
pory lub trybu usuwa poprzedni wynik. Niezgodny plik referencyjny blokuje porównanie (503).
W trybie bieżącym API zwraca pusty indeks przy niezgodnych danych. Zmiana zestawu
referencyjnego wymaga przeliczenia tabeli i aktualizacji skrótów w `server/reference.mjs`.
Build sprawdza projekt bazowy, katalog miejsc, raster i przystanki.

Silnik `src/lib/networkQuality.ts` i API udostępniają `population-weighted-isochrone-area-v2`.
W interfejsie jest schowana w panelu **Ocena sieci** w pasku narzędzi (obok kosztu):
wybierz porę, a potem **Oblicz**. Nic nie jest
liczone przy otwieraniu strony ani przy edycji; po zmianie linii lub przystanków
wynik jest oznaczany jako nieaktualny. **Przestań śledzić wynik** zatrzymuje tylko odpytywanie —
zadanie na serwerze kończy się i trafia do cache.
Wynik `scoreKm2` to ważona średnia powierzchni osiągalnej **z ważnych miejsc**
w 15, 30, 45 i 60 minut; większa wartość oznacza lepszą dostępność. Cztery progi
mają równe wagi. Dla każdego miejsca najpierw liczymy średni czas podróży
z 60 momentów startu w pierwszej godzinie wybranej pory, tak samo jak izochrony
w scenariuszu „średni”. Następnie mierzymy powierzchnię pod każdym progiem.
To powierzchnia pola średnich czasów, a nie średnia 60 osobnych powierzchni.
Obliczenia dotyczą podróży od miejsca do otoczenia; kierunki tras mają znaczenie.

Katalog `src/lib/networkQualityPlaces.ts` zawiera 88 miejsc i 93 punkty z
`miejsca.txt`, współrzędne `[lon, lat]`, źródła OSM i uwagi do niejednoznacznych
nazw. Zwykłe miejsca mają wagę 1, „ważny” 2, „bardzo ważny” 3. Punkty AGH i UJ
Ruczaj dzielą wagę swojego kampusu; dwa kampusy UR dzielą wagę jednego wpisu.
Factory/Futura w Modlniczce jest liczone raz, a IKEA przy Conrada osobno.
Współrzędne są punktami reprezentatywnymi obiektów do weryfikacji, nie pomiarem
wejść. Źródło: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
ODbL; pozycje pobrane przez Photon 4 listopada 2026.

Powierzchnia jest przybliżana stałą siatką 100 × 100 m w obszarze `BBOX` projektu.
Liczone są unikalne komórki w korytarzach dróg pieszych OSM, o promieniu 80 m,
zgodnie z konwencją wizualizacji izochron. Nakładające się drogi nie powielają
powierzchni. Korytarz służy wyłącznie pomiarowi: nie tworzy przejść przez rzeki,
ściany ani odłączone ulice. Nie jest to powierzchnia pełnych działek.

Każda osiągnięta komórka liczy się proporcjonalnie do gęstości zaludnienia w jej
środku, więc wynik to „km² ważone ludnością”. Wagi są znormalizowane do średniej 1
na wszystkich komórkach rastra: komórka dwa razy gęstsza od średniej liczy się
podwójnie, a pole, las czy teren przemysłowy bez mieszkańców wnosi zero. Gęstość
pochodzi z GHSL GHS-POP R2023A (prognoza na 2025 r., siatka 3″ ≈ 100 m), przyciętej
do `BBOX` w `src/lib/populationGrid.ts`. W obszarze jest ok. 1,09 mln mieszkańców,
spis GUS 2021 podaje ok. 1,10 mln. Regenerację opisuje `scripts/import-population.mjs`.
Źródło: © European Commission, JRC, GHSL, CC BY 4.0,
doi:10.2905/2FF68A52-5B5B-4A22-8F40-C41DA8332CFE.
Porównuj projekty przy tym samym katalogu, porze i wycinku OSM. API zwraca wersję
katalogu, źródło gęstości (`populationSource`), czas danych pieszych i rozdzielczość.

Punkt łączy się z drogą do 150 m, a stanowisko do 80 m. Najpierw szukamy najbliższej
drogi w dużej spójnej sieci pieszej (składowej co najmniej o połowie rozmiaru
największej). OSM ma tysiące małych wysepek, np. chodniki wewnątrz galerii,
stadionu czy szkolnego dziedzińca, z których nie da się nigdzie dojść. Taka
wysepka jest używana tylko wtedy, gdy w zasięgu nie ma niczego innego. Brak połączenia punktu
wnosi zero bez usuwania jego wagi z mianownika. `complete: false`,
`connectedWeight` i `places[].anchors` pokazują takie braki oraz odległość
przyłączenia. Odłączony od reszty miasta, ale poprawnie podłączony punkt nadal
ma własny obszar dostępny pieszo. `unconnectedStops` podaje braki stanowisk.
Ukryte linie kursują w obliczeniach, a pusta sieć ma wynik samego marszu.

API działa w development, preview i produkcji:

- `GET /api/network-quality/places` — katalog i jego wersja.
- `POST /api/network-quality`, JSON `{ "proposal": <projekt z eksportu JSON>, "period": "wd_am" }`
  — `202` z `id`, postępem i nagłówkiem `Location`.
- `GET /api/network-quality/<id>` — `202` podczas obliczeń, `200` z
  `{ "status": "done", "result": { "scoreKm2": ..., "weightedAreasKm2": [...], "places": [...] }, ... }`
  po zakończeniu albo `502` po nieudanym zadaniu. Nieznane/wygasłe ID zwraca `404`.

Przykład z wyeksportowanym projektem (wymaga `jq`):

```sh
jq '{proposal: ., period: "wd_am"}' projekt.json > /tmp/transplan-quality-request.json
curl -H 'Content-Type: application/json' --data-binary @/tmp/transplan-quality-request.json \
  http://127.0.0.1:5173/api/network-quality
# Następnie GET pod ścieżkę z Location / ID odpowiedzi.
```

Domyślna skala `"proposal"` odnosi wynik do
[`Optymalizacja/baseline_roboczy.json`](Optymalizacja/baseline_roboczy.json).
`result.normalization` podaje indeks `score`, nazwę i SHA-256 projektu bazowego,
a także `baselineScoreKm2` i `walkingOnlyScoreKm2`. Wysłanie `"scale": "raw"`
zwraca wynik surowy. Jawne `"scale": "gtfs"` nadal udostępnia skalę historyczną
z datą rozkładu w `baselineDate`.

Wydajność: graf jest przygotowywany raz dla wszystkich punktów (przycięte ślepe
drzewa, skrócone łańcuchy stopnia 2), a wyszukiwania wykonuje jądro WebAssembly
z `src/lib/native/meanRouting.c` (`npm run build:routing-kernel`, potrzebny tylko
clang). Dla dużych grafów do 4 workerów dzieli punkty, współdzieląc ten sam
przygotowany model; wynik jest identyczny z obliczeniem jednowątkowym. Cały
Kraków (93 punkty) liczy się ok. 24–28 s na i7-8650U przy pełnym taktowaniu;
na laptopie w trybie oszczędzania energii czasy rosną nawet trzykrotnie.

```text
indeks = 100 × (scoreKm2 − walkingOnlyScoreKm2)
             / (baselineScoreKm2 − walkingOnlyScoreKm2)
```

Sam marsz daje indeks 0, a sieć z pliku bazowego daje 100. Indeks powyżej 100
oznacza większą dostępność z ważnych miejsc w danej porze. W okresie bez zysku
nad samym marszem `score` ma wartość `null` z powodem `baseline-has-no-transit-gain`.

Skrypt zapisuje wartości odniesienia do `src/lib/networkQualityBaseline.ts`.
Żądanie oblicza wyłącznie badany projekt. Domyślne odniesienie korzysta
ze stanowisk wczytanych tak jak przy ocenie projektu, z zapisanych rozkładów
oraz z grafu pieszego OSM. Pomiar z wycinkiem OSM z 26.11.2026 dał
103,339 km² dla samego marszu i 358,999 km² dla porannego szczytu. Wyniki
dla wszystkich miejsc i pór są w `artifacts/network-quality/baseline_roboczy.json`.

Po zmianie projektu bazowego, katalogu stanowisk, danych pieszych lub parametrów
metryki przelicz odniesienie i przebuduj aplikację.

```sh
npm run baseline:quality
npm run baseline:quality -- --period wd_am,wd_pm --workers 4 --dry-run 1
npm run build
```

Do odtworzenia pomiaru na konkretnym wycinku służy `--walking plik.json.gz`.
Wybrane pory można obliczyć bez nadpisywania pełnej tabeli. Opcja `--gtfs-current 1`
lub `--gtfs plik.json` przelicza osobną skalę używaną przy `"scale": "gtfs"`.
Brak danych odniesienia dla pory daje `baseline-missing`, a inna wersja
metryki, katalogu miejsc lub gęstości daje `baseline-catalog-mismatch`.
`baselineDataMatch` wskazuje zgodność danych OSM i katalogu stanowisk
z domyślnym odniesieniem. Panel pokazuje datę i sygnalizuje rozbieżność.

Jeden proces serwera uruchamia najwyżej jedno zadanie (1–4 workery, TRANSPLAN_QUALITY_WORKERS), z limitem
15 minut na obliczenie jednej sieci. Powtórzone żądania trwającego zadania
współdzielą wynik. Inne zadanie
podczas obliczeń zwraca `429`. Cache mieści cztery wyniki przez 15 minut;
zmiana projektu, pory, katalogu przystanków lub pliku OSM zmienia klucz.
Zadania są lokalne dla procesu i znikają po restarcie; przy wielu instancjach
kieruj odpytywanie statusu do tej samej instancji. Zgłoszenia mają limit
6/min na klienta i 12/min na proces, odczyty 120/600. Walidacja projektu,
limity body i ochrona originu są takie same jak dla API zapisu.
Dane piesze współdzielą cache i pobieranie z `/overpass`, także podczas
odświeżania starszej kopii (`walkingStale` w odpowiedzi).

Batch przygotowuje raz rozkłady, przyłączenia przystanków, graf i geometrię
rastra. Obszary są liczone bez budowania wielokątów i linii GeoJSON; w pamięci
pozostaje tylko wynik bieżącego początku. Zwykłe izochrony grupują komórki
według pasm zamiast skanować cały raster osobno dla każdego pasma.

Pliki do sprawdzenia położeń:
`artifacts/network-quality/miejsca.kmz` i `miejsca.kml`. Kolory odpowiadają
wagom; opisy zawierają nazwy, wagę punktu, źródła i uwagi. Po zmianie katalogu
podnieś `NETWORK_QUALITY_CATALOG_VERSION` i wygeneruj je ponownie:

```sh
npm run export:quality-places
npm run benchmark:quality
# Dodatkowo porównanie geometrii i czasu ze źródłem izochron z HEAD:
npm run benchmark:quality -- --baseline
```

Benchmark używa syntetycznej sieci 1681 wierzchołków, 3280 odcinków,
12 początków i 120 próbek odjazdu. Przykładowy pomiar na Node 22.23.4:
pełne izochrony wszystkich początków 418 ms, metryka w batchu 56 ms
(około 7,5× szybciej). To pomiar syntetyczny, nie prognoza czasu dla pełnego
Krakowa. Porównanie starego i nowego wyznaczania konturów sprawdza identyczność
GeoJSON, pasm i metadanych dla gęstego oraz rzadkiego grafu.

Pomiar rzeczywistego Krakowa z 4 listopada 2026, na Intel Core i7-8650U
1,90 GHz i Node 22.23.4: **566,458 s (9 min 26 s)** dla wszystkich 88 miejsc /
93 punktów, okres `wd_am`, 120 momentów startu. Graf ma 849 404 wierzchołki
i 911 018 odcinków; GTFS daje 256 linii/wariantów, w tym 217 aktywnych w tej porze.
Wszystkie 93 punkty są podłączone, bez brakujących stanowisk. Pomiar obejmuje
przygotowanie grafu i rastra, bez cache wyniku. Import GTFS i parsowanie OSM
zajęły dodatkowo 31,716 s; pobieranie danych nie jest wliczone.

Referencja samego marszu zajęła **41,116 s**. Surowy baseline GTFS ma
108,7403875 km², sam marsz 18,6941 km²; normalizacja potwierdziła indeksy
odpowiednio **100** i **0**. Raporty i wyniki dla poszczególnych miejsc są w
`artifacts/network-quality/krakow-benchmark.json`,
`krakow-benchmark.result.json`, `krakow-normalization-benchmark.json`
i `krakow-normalization-benchmark.result.json`. Są to pomiary dwóch batchy
silnika; zimne żądanie normalizacji dodatkowo oblicza badany projekt.

Pełny pomiar na rzeczywistych danych można odtworzyć bez pobierania w skrypcie:

```sh
npm run benchmark:quality-city -- --walking walking.json --tram T.zip --bus A.zip \
  --mobilis M.zip --period wd_am --output artifacts/network-quality/krakow-benchmark.json
# Osobny pomiar samego marszu i przeliczenie otrzymanego baseline’u na indeks 100:
npm run benchmark:quality-city -- --walking walking.json \
  --baseline-result artifacts/network-quality/krakow-benchmark.result.json \
  --output artifacts/network-quality/krakow-normalization-benchmark.json
```

Raport rozdziela import/parsing od obliczeń oraz zapisuje liczbę punktów,
wierzchołków, linii, połączeń z drogami, wersję GTFS i parametry komputera.

## Planer przejazdu

Wybierz **Trasa**, wskaż start A i cel B na mapie albo wyszukaj przystanki,
adresy lub miejsca. Wybierz dzień i godzinę, a następnie **Znajdź trasę**.
Planer korzysta z linii projektu (także ukrytych), całodniowych odjazdów,
koordynacji i sieci pieszej OSM. Kolorowe odcinki pokazują przejazd, a przerywana
linia — marsz. Lista podaje godziny, przesiadki i oczekiwanie. Znaczniki A i B są domyślnie
przeciągalne. Po pierwszym wyszukaniu zmiana punktu, godziny lub dnia
automatycznie przelicza trasę (po krótkim opóźnieniu, aby nie liczyć każdego
ruchu suwaka). Godzinę można wpisać w formacie 24-godzinnym, przesuwać
przyciskami ±5/±15 minut albo suwakiem. **Teraz** ustawia godzinę i typ dnia
według strefy Europe/Warsaw.

Wyszukiwanie wybiera najwcześniejszy dojazd; przy równych godzinach preferuje
mniej przesiadek, następnie mniej marszu. Kurs kończy przejazd według pory,
w której odjechał z początku trasy, także po granicy kolejnej pory. Dojścia
łączą punkty z siecią pieszą do 150 m, a stanowiska do 80 m. Przy brakach
połączeń OSM planer pokazuje błąd zamiast prostej trasy przez przeszkody.
Rozkłady dotyczą wybranego typu dnia, bez opóźnień i kursów rozpoczynających
się następnego dnia; ostatnie kursy mogą dojeżdżać po północy.

Przystanki są wyszukiwane lokalnie. Przycisk **Szukaj miejsca** wysyła jawne
zapytanie przez `/geocode` do [Photon](https://github.com/komoot/photon/blob/master/docs/api-v1.md).
Serwer ogranicza obszar do Krakowa i okolic, buforuje wyniki przez dobę oraz
ogranicza zapytania do jednego na sekundę. Nie wysyła zapytań przy każdym
znaku. `TRANSPLAN_GEOCODER_URL` pozwala wskazać własny serwer Photon.
Korzystanie z publicznej instancji podlega jej [zasadom rozsądnego obciążenia](https://github.com/komoot/photon#demo-server).

## Wspólna sieć bez kont

Kliknij **Udostępnij**, a następnie **Wyślij projekt i utwórz linki**. Projekt staje się wspólną siecią, a jego UUID trafia do adresu przeglądarki. Sekrety pozostają w pamięci
aktualnej karty (`sessionStorage`); po inicjalizacji są usuwane z adresu. Dotychczasowy lokalny projekt pozostaje
pod adresem bez parametrów. Okno udostępniania pokazuje dwa stałe linki:

- **Podgląd na żywo**: `?network=<uuid>` — odczyt, bez prawa zapisu.
- **Wspólna edycja**: `?network=<uuid>#write=<secret-uuid>` — odczyt i zapis.

Właściciel otrzymuje dodatkowy prywatny **link zarządzania** `?network=<uuid>#owner=<secret-uuid>`.
Należy go zachować dla siebie. Pozwala on tworzyć nowy link edycji i unieważniać poprzedni
w oknie udostępniania. Edytorzy nie otrzymują tego uprawnienia. Link edycji wygasa po 30 dniach;
właściciel może go odnowić. Fragment po `#` nie jest wysyłany w żądaniu HTTP.
Starsze linki z `&write=` są nadal odczytywane i czyszczone po otwarciu, ale ich pierwsze
żądanie może pozostać w logach proxy — konfiguracja logów powinna pomijać query i Authorization.
Przejście zwykłym linkiem podglądu nie przywraca uprawnień z wcześniejszej sesji.

Wszystkie osoby korzystają z tej samej sieci. Zmiany zapisują się automatycznie,
a uczestnicy sprawdzają zmiany co 2–12 sekund. Ukryte karty wstrzymują odczyty.
Po 403, 404, 413 i 507 synchronizacja czeka na ręczne wznowienie. Błędy przejściowe
uruchamiają opóźnienie do 60 sekund z uwzględnieniem Retry-After. Odświeżenie strony
pobiera aktualny stan z serwera. Podgląd nie ujawnia sekretu edycji. Serwer
sprawdza sekret przy każdym zapisie; przechowuje tylko jego skrót SHA-256.
Posiadacz linku do edycji może też przekazać go kolejnym osobom.

Zapisy używają numerów wersji, aby uniknąć cichego nadpisywania nowszych zmian.
Niezależne zmiany różnych linii, przystanków i pól łączą się automatycznie.
Zmiana tego samego pola przez dwie osoby zatrzymuje zapis i pokazuje wybór
spornych zmian. Pozostałe, niesporne zmiany obu osób zostają zachowane.
Sekwencje przystanków, geometrie i tablice odcinków są łączone jako całość.
Podczas obliczania trasy synchronizacja czeka na zakończenie operacji.

Plik → Odzyskaj szkic pokazuje kopie z IndexedDB. Zapis współdzielony zachowuje
synchroniczną kopię awaryjną w localStorage do potwierdzenia transakcji. Po siedmiu dniach
sprzątane są tylko kopie oznaczone jako zsynchronizowane. Niewysłane zmiany edytora i ich wersja bazowa są zapisywane w przeglądarce,
aby można je było odzyskać po odświeżeniu lub chwilowym braku połączenia
(o ile przeglądarka pozwala zapisać dane). Stan synchronizacji jest widoczny
nad mapą. Przy zamykaniu strony z niewysłanymi zmianami pojawia się ostrzeżenie.

Nie ma kont ani listy publicznych sieci. Link podglądu pozostaje aktywny do usunięcia sieci;
link edycji ma ograniczony czas życia i może zostać unieważniony.
Katalog sieci zawiera kolejne wersje JSON oraz skrót sekretu edycji. Należy go
zachowywać między wdrożeniami; administrator może usunąć sieć wraz z jej katalogiem.
Maksymalny rozmiar pojedynczego zapisu to 10 MiB. Serwer i import JSON sprawdzają ścisły schemat,
rozmiary kolekcji, identyfikatory, współrzędne, czasy, kolory i dozwolone takty 4–240 min.
Nieznane pola i niepoprawne powiązania są odrzucane. Błędy importu należy poprawić w pliku;
serwer nie usuwa nieznanych pól po cichu.

## Limity bezpieczeństwa i API

W profilu produkcyjnym ochrona miejsca (`TRANSPLAN_STORAGE_GUARD=1`) blokuje nowe
udostępnienia przy 80% dysku lub budżetu. Po wyczerpaniu dostępnego miejsca program
sprząta stare wersje i nieaktywne projekty serwerowe według [zasad retencji](deploy/README.md).
Kopie w przeglądarce i pobrane pliki JSON pozostają na urządzeniu.

Domyślna pojemność sieci to 1 GiB, do 1000 sieci i do 5 najnowszych rewizji każdej sieci
(wliczając bieżącą). `TRANSPLAN_MAX_STORAGE_BYTES`, `TRANSPLAN_MAX_NETWORKS` oraz
`TRANSPLAN_RETAINED_REVISIONS` zmieniają te limity. Przekroczenie pojemności zwraca 507.
Rezerwacje pojemności są zapisywane przed danymi, pod wspólną blokadą. Po awarii w trakcie
zapisu mogą pozostać ostrożnie zawyżone; po ręcznym usuwaniu sieci należy zatrzymać wszystkie
instancje, usunąć `data/networks/.budget.json` i uruchomić je ponownie, aby przeliczyć zajętość.
Nie usuwać pliku budżetu podczas działania serwerów. Istniejące katalogi są uwzględniane
w pierwszym przeliczeniu, a wskaźniki bieżących rewizji migrują się przy odczycie.
Stara historia jest przycinana przy kolejnym zapisie danej sieci.

Ograniczenia na minutę, odpowiednio na adres klienta / proces: tworzenie 10/60,
zapisy i zarządzanie linkami 120/600, odczyty sieci 600/6000, OSM i każde z pozostałych
API 60/300. Przekroczenie zwraca 429 z `Retry-After`. Serwer używa adresu połączenia TCP,
nie ufa `X-Forwarded-For`. Ustawienie TRANSPLAN_TRUSTED_PROXY na dokładny adres IP
bezpośredniego proxy pozwala odczytywać nadpisywany przez nie X-Real-IP. Dodatkowe limity
na krawędzi infrastruktury można ustawić dla rzeczywistego IP klienta. Limity ruchu są per proces,
limity dysku i liczby sieci są wspólne dla instancji korzystających z tego samego katalogu.
Jednoczesne buforowanie body JSON ma budżet 40 MiB, a kolejka zapisów ma najwyżej 8 pozycji.

Wszystkie endpointy sprawdzają URL, dozwolone i niepowtarzające się parametry query oraz
używane nagłówki. Zapisy wymagają poprawnego UTF-8 i `application/json`, odrzucają kompresję body,
obce originy i nadmiarowe pola. GET nie przyjmuje body. `revision` jest dodatnią bezpieczną
liczbą całkowitą, a `refresh` dopuszcza wyłącznie `1`. Serwer ma CSP, ochronę przed ramkami,
`nosniff` i `strict-origin`; HTML nie jest buforowany. Polityka Referer przekazuje
wyłącznie origin (bez ścieżki, query i sekretów), wymagany przez serwer kafelków OSM. HTTPS oraz HSTS należy skonfigurować
na produkcyjnym reverse proxy. Dev i preview domyślnie nasłuchują tylko na loopback.

Zarządzanie linkami: `POST /api/networks/<uuid>/access`, JSON `{ "action": "rotate" }`
albo `{ "action": "revoke" }` lub `{ "action": "delete" }` (tylko właściciel, usuwa wszystkie rewizje), z `Authorization: Bearer <owner-token>`. Starsza sieć bez właściciela
pozwala jednorazowo użyć aktualnego, niewygasłego tokenu edycji; odpowiedź przekazuje prywatny
`ownerToken`, który trzeba zachować. Starsze tokeny bez daty wygasają 30 dni po modyfikacji
pliku `access.json`. Nowe sieci nie pozwalają edytorowi przejąć roli właściciela.

Fallback routingu Valhalla/OSRM działa bezpośrednio w przeglądarce, tak jak dotychczas w produkcji.
Development nie wystawia już dodatkowego proxy `/valhalla`.

## Sprawdzenie

Stanowiska są importowane wyłącznie z oficjalnego **GTFS ZTP Kraków**:
MPK autobusy (`GTFS_KRK_A.zip`), Mobilis (`GTFS_KRK_M.zip`) i tramwaje
(`GTFS_KRK_T.zip`). OSM służy do dróg, torów i mapy.

Klucz scalania to dokładna nazwa `stop_name` oraz numer stanowiska
(`platform_code`, a w aktualnych plikach ZTP `stop_desc`). Wielkość liter,
polskie znaki i pełne nazwy mają znaczenie. Ten sam klucz łączy rekordy
różnych operatorów i rodzajów transportu niezależnie od odległości; inne numery
stanowisk pozostają osobne nawet w tym samym miejscu. Współrzędne pochodzą
z GTFS, z pierwszeństwem MPK przed Mobilis. Grupy przystankowe w widoku sieci
łączą stanowiska o tej samej nazwie bazowej w promieniu 250 m, również z różnymi
numerami i dla różnych rodzajów transportu. To grupowanie nie usuwa rekordów
z katalogu ani nie zmienia sekwencji stanowisk linii. Obsługa grupy w obu
kierunkach daje jedną kropkę na linię; obsługa w jednym kierunku daje strzałkę.
Ręczne grupy pozostają dostępne.

Ponowny import wymaga Node.js oraz `unzip`. Bez argumentów pobiera trzy
aktualne archiwa ZTP; można też podać trzy lokalne pliki w kolejności A/M/T:

```sh
node scripts/import-stops.mjs
# lub: node scripts/import-stops.mjs A.zip M.zip T.zip
npm run build
```

Wynik trafia atomowo do `public/stops.json`. Po imporcie kliknij
**Plik → Odśwież dane** lub przeładuj aplikację z pustym cache przystanków.
Katalog jest buforowany w przeglądarce przez 7 dni, a przycisk omija cache.
Nie ma automatycznego powrotu do przystanków OSM. Import z 31.10.2026 daje
**3285 unikalnych stanowisk** w skonfigurowanym obszarze z 4225 wierszy GTFS.

Importer przetwarza również `routes.txt`, `trips.txt` i `stop_times.txt`, zapisując
`public/gtfs-times.json`. Indeks obejmuje kolejne stanowiska w jednym kursie,
osobno dla kierunku A → B oraz rodzaju transportu. Czas to różnica między
odjazdem z A a przyjazdem do B; dla wielu przejazdów wybieramy medianę.
Uwzględniamy poprawną kolejność `stop_sequence` oraz godziny po północy,
np. `25:10:00`. Nie łączymy par przez pominięte przystanki ani między kursami.

Czasy nowych odcinków oraz istniejących odcinków automatycznych korzystają
najpierw z GTFS. Bez pasującej relacji aplikacja szacuje czas z długości trasy
i prędkości domyślnej. Edytor oznacza czasy rozkładowe jako **GTFS** i pokazuje
liczbę przejazdów w podpowiedzi. Czasy są zaokrąglane do pełnych minut,
minimum 1 min. Wartości wpisane ręcznie pozostają zachowane; przycisk ↻
przywraca czas z GTFS lub oszacowanie. Indeks z obecnych plików ma 3974 relacje.

Stare identyfikatory OSM są przechowywane jako aliasy do migracji zapisanych
linii. Opcjonalny czwarty argument skryptu przyjmuje dawny zrzut Overpass
wyłącznie do uzupełnienia aliasów. Ponowne importy zachowują dotychczasowe
aliasy. Zapisane przebiegi, czasy, lokalne propozycje, grupy i przesunięcia
pozostają zachowane. Używany przystanek, którego nie ma w GTFS, zostaje
lokalną propozycją projektu zamiast zerwać linię.

Panel przystanku pozwala przesunąć stanowisko oraz zmienić jego nazwę i typ
(autobus, tramwaj, autobus + tramwaj). Edycje są zapisywane w projekcie,
przetrwają odświeżenie katalogu i eksport/import oraz synchronizują się
w sieci współdzielonej. Identyfikatory i przebiegi istniejących linii pozostają
zachowane. Podgląd bez prawa edycji nie pozwala zmieniać przystanków.

Źródła: [GTFS ZTP Kraków](https://gtfs.ztp.krakow.pl/).
Aliasy migracji: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.

```sh
npm test
npm run build
```

Testy współpracy uruchamiają lokalne serwery HTTP i sprawdzają uprawnienia,
równoległe zapisy, konflikty, podgląd, ponawianie oraz trwałość po restarcie.
Dodatkowe scenariusze edytora opisano w [tests/README.md](tests/README.md).

## Import sieci do edytora

**Plik → Importuj sieć bazową** wczytuje `Optymalizacja/baseline_roboczy.json`,
czyli sieć używaną jako indeks 100 w porównawczej ocenie jakości. Po potwierdzeniu
edytor pobiera kopię JSON bieżącego projektu i zastępuje cały projekt bazą.
Zapisane odjazdy i czasy przejazdu są przenoszone z bazy.

**Plik → Importuj bieżący GTFS** pobiera oficjalne pliki ZTP Kraków (T, A, M)
i pokazuje podgląd przed zastąpieniem linii. Przed importem pobierana jest kopia
obecnego projektu w JSON. Lokalne przystanki, przesunięte stanowiska, torowiska
i oznaczenia budowy pozostają w projekcie.

Import wybiera reprezentatywny dzień roboczy i sobotę z najbliższych 21 dni,
z uwzględnieniem `calendar_dates`; konkretne daty i wersje są w podglądzie.
Weekend przybliżamy sobotą. Dla każdego kierunku i okresu dobieramy takt
z opcji edytora (4–240 min) do mediany odstępów odjazdów, a przesunięcie co 1 min
minimalizuje błąd dopasowania do tej siatki. Wspólny takt linii bierze częstszy
z kierunków, po czym oba przesunięcia są ponownie dopasowywane do tego taktu.
Ramy kursowania ograniczają generowane odjazdy do obsługiwanej części okresu.

Warianty: wzorzec przystanków staje się osobnym wariantem (A, B…) tylko wtedy, gdy
jest prawdziwym odgałęzieniem albo krótszym kursem jeżdżącym przez cały dzień
(w dni robocze 6–19 co najmniej 30% kursów linii głównej, np. 7B). Krótsze kursy
bez regularnej obsługi dziennej, czyli zjazdy i wyjazdy z zajezdni (np. dawne
22B i 22C), są pomijane. Kursy z objazdem przez 1–2 przystanki albo z innego
stanowiska dołączają do odjazdów linii głównej. Raport importu podaje liczbę
pominiętych i dołączonych kursów.

Dla GTFS ZTP Kraków import stosuje krakowską numerację: tramwaje 6x oraz autobusy
6xx i 9xx to linie nocne i kursują tylko w nocy (23:30–4:00, w dni robocze i w weekend).
Linie dzienne w nocy nie kursują. Poranne kursy weekendowe od 4:00 należą do pory
„Rano” (4:00–10:00). To walidacja oficjalnego rozkładu przy imporcie; edytowane linie
nie podlegają tej regule.

**Rzeczywisty rozkład.** Import zapisuje w linii (`gtfsSchedule`) prawdziwe odjazdy
z pierwszego przystanku każdego kierunku, osobno dla dnia roboczego i weekendu,
w pełnych minutach (ok. 130 kB dla Krakowa). Dopóki linia ich nie straci, rozkład dnia,
planer podróży, izochrony (JS i kernel WASM), koszty i ocena sieci korzystają
z tych odjazdów. Takt, przesunięcia i ramy kursowania są wtedy tylko przybliżeniem
pokazywanym na suwakach. Zmiana taktu, przesunięcia, ram, koordynacji albo listy
przystanków (albo przycisk „Przełącz na takt”) usuwa rozkład, a linia jeździ dalej
według dopasowanego taktu. Nazwa, kolor, tabor i czasy przejazdu nie wpływają na rozkład.
Takie linie nie uczestniczą w koordynacji, dopóki nie przejdą na takt.

**Dzień i noc.** Linie kursujące tylko w porach nocnych mają w lewym panelu osobną
kategorię „Linie nocne”. Przełącznik Dzień/Noc wybiera sieć rysowaną na mapie: w dzień
linie z taktem w porach dziennych, w nocy linie z taktem nocnym (grubość według taktu
nocnego). Wybranie linii z drugiej sieci przełącza widok.
Noc ma osobne takty.
Włączenie taktu w wcześniej nieobsługiwanej porze uruchamia ją w całym okresie.

Wariant to uporządkowana lista stanowisk, niezależnie od `shape_id`
i błędnie powielonego `direction_id`.
Zostaje dominujący wariant każdego kierunku oraz pozostałe z przynajmniej
4 kursami i co najmniej 10% liczby kursów dominującego. Przeciwne kierunki
łączymy według krańcówek, także gdy źródło oznacza oba tym samym kierunkiem; regularne warianty dostają sufiksy A, B…
GTFS `shapes.txt` daje geometrię, a mediany czasów między kolejnymi odjazdami
— czasy odcinków. Zaimportowane czasy nie są nadpisywane globalnym cache czasów.
Brakujący lub niepasujący kształt daje jawnie policzone połączenie proste.
Trasy poza obszarem projektu są ograniczane do najdłuższego spójnego ciągu
stanowisk wewnątrz niego; nie łączymy przez brakujące przystanki poza granicą.
Tabor ma domyślnie 12 m dla autobusu i 33 m dla tramwaju.

Kropki przy tytułach **Tramwaje** i **Autobusy**, wyrównane do kropek
poszczególnych linii, ukrywają lub pokazują całą kategorię jednym kliknięciem,
niezależnie od filtra listy. Ukryte linie nadal kursują w obliczeniach.

GTFS zawiera rozkłady, bez pozycji GPS na żywo. API `/api/gtfs` buforuje wynik
przez 24 godziny w `data/gtfs`; przy zmianie dnia przelicza dobór dni rozkładu.
Archiwa ZIP ZTP (T, A, M) są przechowywane w `data/gtfs/archives` przez 24 godziny
i współdzielone przez import sieci, generowanie katalogu przystanków i indeksu czasów.
Nowy dzień nie wymaga ponownego pobrania świeżych ZIP-ów. Przy odświeżaniu serwer
wysyła ETag/Last-Modified, jeśli źródło je udostępniło, więc niezmieniony ZIP może
zostać potwierdzony odpowiedzią 304 bez transferu archiwum.
**Sprawdź aktualizacje** może sprawdzić źródło najwyżej raz na godzinę.
Równoległe żądania współdzielą pobranie, a awaria uruchamia 15-minutową przerwę
przed ponowieniem. Starsza poprawna kopia pozostaje dostępna podczas odświeżania
i awarii. `TRANSPLAN_GTFS_CACHE_DIR` zmienia katalog cache GTFS. Oba katalogi cache
powinny być trwałe między restartami i wdrożeniami. Można przygotować cache z CLI:

```sh
npm run import:gtfs
```

Duże projekty i pamięć podręczna mapy są kompresowane w pamięci przeglądarki;
JSON eksportu i udostępniania zachowuje zwykły format. Widok sieciowy wyszukuje
sąsiednie grupy w indeksie przestrzennym, a szerokość wspólnej wiązki ma limit
48 px, aby dziesiątki równoległych linii nie zasłaniały mapy.
