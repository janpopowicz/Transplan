# Kraków · przebudowa sieci i obciążenie torów

[Projekt do importu w Transplanie](siec_projektowana.json) ·
[Podgląd projektu](http://127.0.0.1:5176/?network=e36d6004-b252-4748-85f7-2b4c6f3318a5) ·
[Mapa obciążenia](mapa-obciazenia.html) · [Dane torów w GeoJSON](obciazenie-torow.geojson)

## Wynik i koszt

Indeks porannego szczytu wynosi **110,02** względem `baseline_roboczy.json`.
Powierzchnia osiągalna w badanych progach to 384,62 km² ważonych ludnością
wobec 359,00 km² w bazie. Projekt ma 251 linii, w tym 24 tramwajowe
i 227 autobusowych. [Wyniki wszystkich pór](wyniki_projektu.json)

| Dzień | Baza według Transplanu | Projekt według Transplanu | Kontrola z konkretnych odjazdów projektu |
|---|---:|---:|---:|
| Roboczy | 3 996 129 zł | **4 087 960 zł** | **4 097 040 zł** |
| Sobota | 2 476 448 zł | 2 581 955 zł | 2 592 046 zł |

Oba sposoby liczenia mieszczą się w limicie 4 100 000 zł. Model liczy
wozokilometry kursów pasażerskich. Szacunek na podstawie czasów jazdy,
postojów i liczby odjazdów daje w porannym szczycie 694 autobusy i
236 tramwajów, wobec 679 i 290 w poprzednim projekcie. Szacunek bazy
to odpowiednio 482 i 210. Projekt wymaga potwierdzenia dostępności
taboru autobusowego, obsady i wykonalności obiegów.

| Pora | Baza | Poprzedni projekt | Przebudowana sieć |
|---|---:|---:|---:|
| Roboczy · noc | 100,00 | 122,40 | 122,40 |
| Roboczy · wczesny ranek | 100,00 | 103,91 | 105,01 |
| Roboczy · poranny szczyt | 100,00 | 110,39 | 110,02 |
| Roboczy · międzyszczyt | 100,00 | 99,98 | 100,13 |
| Roboczy · popołudniowy szczyt | 100,00 | 100,38 | 100,67 |
| Roboczy · wieczór | 100,00 | 99,41 | 98,29 |
| Sobota · noc | 100,00 | 121,61 | 121,61 |
| Sobota · rano | 100,00 | 101,99 | 102,99 |
| Sobota · południe i popołudnie | 100,00 | 101,89 | 103,20 |
| Sobota · późny wieczór | 100,00 | 101,43 | 100,89 |

Standardowy indeks używa 60 próbek startu między 6:00 i 7:00 oraz
porannego taktu tramwajów przez podróż. W dodatkowej kontroli użyto
pełnodobowych odjazdów, a bazę przeliczono osobno dla każdej godziny.
Indeksy dla 6:00–7:00, 7:00–8:00 i 8:00–9:00 wyniosły odpowiednio
109,43, 109,10 i 109,47.

## Najważniejsze zmiany tras

- **7 i 20 zamieniają pary końcówek.** 7 łączy Górkę Narodową
  z Małym Płaszowem przez tunel, Rondo Mogilskie i Zabłocie. 20 łączy
  Cichy Kącik z Borkiem Fałęckim. 7 zastępuje wcześniejszą rodzinę 7A/7B,
  która rozwidlała się na południu w rejonie Kurdwanowa.
- **21 przejmuje część relacji 16 i wydłuża się z Bardosa do Pleszowa.**
  Łączy Os. Piastów z Pleszowem przez Plac Centralny i Kombinat.
  Wycofano okrężną 16 oraz 28. Dojazdy ze wspólnych odcinków pozostają
  w sieci dzięki pozostałym liniom, z lokalnymi przesiadkami zamiast części
  dawnych relacji bezpośrednich. Kontrola porannego rozkładu potwierdziła
  obsługę wszystkich zespołów przystankowych obsługiwanych wcześniej.
- **26 jedzie przez Halę Targową.** W relacji Ruczaj–Kopiec Wandy omija
  pętlę przejazdową przez okolice Dworca Głównego i Rondo Mogilskie.
  Zmiana zdejmuje ten kurs ze wspólnego odcinka w centrum.
- **45A i 46 przejmują część kursów 125 i 128.** 45A daje Złocieniowi
  bezpośredni dojazd przez okolice Areny i Rondo Polsad do Górki
  Narodowej. 46 łączy rejon Zajezdni Płaszów z Dworcem Głównym Wschód.
  Pozostałe kursy 125 i 128 utrzymują pierwotne pary końcówek.
- **Nowe połączenia poprzeczne** obejmują m.in. 76 z Rżąki do Kombinatu,
  57 z Mydlnik do Czyżyn, 166 z Klinów na Czerwone Maki oraz 38B
  z Kombinatu na Kliny. Skrócono lub rozrzedzono część równoległych ofert
  poza porannym szczytem. Część nowych relacji kursuje tylko w porach,
  w których wzmacnia dojazdy.
- **111 obejmuje obie strony pętli z Pleszowa.** Przeciwne kursy dawnych
  111 i 161 zachowały swoje trasy i odjazdy pod jednym numerem.
  Warianty 123A/B połączono w 123. Obsługę odnogi przy zajezdni
  zapewniają także inne linie.
- **X21 zachowuje trasę przez Trasę Łagiewnicką** oraz 20 kursów w każdą
  stronę w szczycie 6:00–9:00. W projekcie pozostały stanowiska
  Norymberska 05 i Rostworowskiego 06. X12 zachowuje trasę przez
  Rybałtowską, 204 przez Wieliczka Park Handlowy, a 69B oba kierunki.
  [Spis numerów autobusów](siec_projektowana-numery.json)

Każdy z 11 284 odcinków końcowego projektu ma geometrię i czas jazdy
identyczne z odpowiednim odcinkiem z poprzedniego projektu. Nowe relacje
powstały przez łączenie takich odcinków. Katalog miejsc, sieć piesza OSM
i metoda liczenia oceny odpowiadają bazie odniesienia.

## Przepustowość tramwajów

Maksimum przed zmianą wynosiło 58 tramwajów w godzinie w jednym
kierunku. Nowe maksima to **43 rano i 36 po południu**. Rano górne wartości
pojawiają się m.in. w ciągu Rondo Mogilskie–Białucha–Wieczysta, w rejonie
Kabla i Bieżanowskiej oraz przy Poczcie Głównej.

Mapa pokazuje największą liczbę przejazdów w ruchomym oknie 60 minut
mieszczącym się w szczycie 6:00–9:00 lub 14:00–18:30. Dla wybranego
fragmentu można sprawdzić obciążenie w obu kierunkach. Powyżej 40
odcinek zbliża się do granicy, a 44 to przyjęty sufit w kierunku.
Obliczenie wykorzystuje rzeczywiste odjazdy z rozkładu projektu i czas
dojazdu do odcinka. Pokazuje kursy pasażerskie.

Audyt dopasował 99,83% długości przebiegów linii do fizycznego toru
z wycinka OSM z 26 listopada 2026 r. Reszta to łącznie ok. 1,02 km
geometrii po zsumowaniu wszystkich przebiegów, także powtarzających się.
Niepewne przypisania są kreskowane i mają liczbę kursów na geometrii
projektu. Dla dopasowanych torów żaden fragment nie przekracza 44.
Dane przestrzenne pochodzą od [OpenStreetMap](https://www.openstreetmap.org/copyright).

## Co wykazały porównania

| Wariant | Poranny indeks | Koszt dnia roboczego w Transplanie | Rezultat |
|---|---:|---:|---|
| Poprzedni projekt | 110,39 | 4 194 664 zł | Do 58 tramwajów/h i koszt ponad nowy limit |
| 21 do Pleszowa, 26 przez Halę, pierwsza para autobusów | 103,53 | 3 805 495 zł | Do 45 tramwajów/h, zbyt wysoki szczytowy przepływ |
| Nowe połączenia Klinów i wschodu | 105,63 | 4 003 590 zł | Maksimum 44 tramwaje/h |
| Lżejszy wariant po scaleniu usług i koordynacji | 108,96 | 4 064 878 zł | 654 autobusy i 235 tramwajów w szczycie według szacunku |
| Zamiana końcówek 7 i 20 oraz koordynacja | **110,02** | **4 087 960 zł** | Maksimum 43 tramwaje/h rano |

W lżejszym wariancie sama koordynacja minut odjazdów podniosła wynik
z 108,14 do 108,96 przy tej samej liczbie kursów i koszcie. W końcowej
wersji zmieniono również przydział tras i częstotliwości. Zwiększony
poranny ruch autobusowy oraz spadek oceny wieczornej do 98,29 są
najważniejszymi kompromisami projektu.

## Odtworzenie

Polecenia uruchamia się z katalogu głównego. Plik
[przebudowa-sieci.json](przebudowa-sieci.json) zawiera zmiany
rozkładów i odwołania do odcinków źródłowych.

```sh
walking=data/overpass/60868f48d226d284f63d4a239782dd31aade8eb01507bc513b7beb83301aaa8d.json.gz
tracks=data/overpass/48f1d481cdc267cb3393240ad88d64271b99f0ac6b4676e52337fcb02b87cb32.json.gz
roads=data/overpass/6d4720438f031a6212cec6bc09b18ba56196b11d476622fc42fe9778c317934e.json.gz
node Optymalizacja/zbuduj-siec.mjs full Optymalizacja/siec_projektowana.json
node_modules/.bin/esbuild Optymalizacja/porownaj-siec.ts --bundle --platform=node --format=esm --outfile=/tmp/transplan-porownaj.mjs
node /tmp/transplan-porownaj.mjs Optymalizacja/siec_projektowana.json "$walking" \
  wd_am,wd_pm,wd_mid,wd_eve,wd_early,we_day,we_morn,we_late,wd_night,we_night Optymalizacja/wyniki_projektu.json
node_modules/.bin/esbuild Optymalizacja/obciazenie-torow.ts --bundle --platform=node --format=esm --outfile=/tmp/transplan-obciazenie.mjs
node /tmp/transplan-obciazenie.mjs Optymalizacja/siec_projektowana.json "$tracks" Optymalizacja/obciazenie-torow.geojson
python3 Optymalizacja/generuj-mape-obciazenia.py Optymalizacja/siec_projektowana.json \
  Optymalizacja/obciazenie-torow.geojson "$roads" Optymalizacja/mapa-obciazenia.html
```
