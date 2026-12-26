# Pięć nowych relacji autobusowych w Krakowie

[Sieć do importu](siec_piec_relacji_fazy.json) · [Wyniki wszystkich pór i poszczególnych miejsc](wyniki_piec_relacji_fazy.json)

## Dostępność

Baza wynosi 100 w każdej porze. Indeks mierzy przyrost dostępności zapewniany przez transport względem samego marszu. Powierzchnie w dwóch ostatnich kolumnach są ważone ludnością.

| Pora | Poprzedni wariant wieczorny | Pięć relacji | Baza, km² | Pięć relacji, km² |
|---|---:|---:|---:|---:|
| Roboczy · noc | 122,40 | 122,40 | 134,10 | 140,99 |
| Roboczy · wczesny ranek | 105,01 | 105,21 | 306,15 | 316,71 |
| Roboczy · szczyt poranny | 110,02 | 105,21 | 359,00 | 372,32 |
| Roboczy · międzyszczyt | 100,13 | 105,02 | 344,59 | 356,69 |
| Roboczy · szczyt popołudniowy | 100,67 | 104,79 | 359,82 | 372,10 |
| Roboczy · wieczór | 100,00 | 104,36 | 340,59 | 350,93 |
| Sobota · noc | 121,61 | 120,21 | 156,14 | 166,82 |
| Sobota · rano | 102,99 | 115,06 | 260,49 | 284,15 |
| Sobota · dzień | 103,20 | 103,33 | 323,95 | 331,30 |
| Sobota · późny wieczór | 100,89 | 104,76 | 307,85 | 317,58 |

## Koszt

| Dzień | Baza | Poprzedni wariant wieczorny | Pięć relacji | Zmiana wobec bazy |
|---|---:|---:|---:|---:|
| Roboczy | 3 996 129 zł | 4 175 357 zł | 4 166 418 zł | +4,26% |
| Sobota | 2 476 448 zł | 2 581 955 zł | 2 580 183 zł | +4,19% |

Dodatkowa kontrola mnożąca liczbę odjazdów z pełnodobowego rozkładu przez długość właściwego kierunku i stawkę za kilometr dała 4 167 787 zł i 2 579 989 zł. Dla bazy ten sam rachunek dał 4 015 814 zł i 2 492 594 zł. Oba porównania mieszczą się w limicie. Koszty obejmują kursy pasażerskie. Dostępność taboru, obsady i stanowisk postojowych wymaga analizy obiegów.

## Zmiany tras i rozkładów

| Linia | Relacja | Minuty tam / z powrotem | Takty robocze od wczesnego rana do wieczora | Takty sobotnie rano / dzień / późny wieczór |
|---|---|---:|---|---|
| X90 | Bieżanów Potrzask — Łagiewniki | 36 / 43 | 30 / 12 / 15 / 15 / 15 | 40 / 20 / 40 |
| X91 | Skotniki Szkoła — Witkowice | 50 / 50 | 30 / 12 / 15 / 15 / 15 | 40 / 20 / 40 |
| X93 | Borek Fałęcki — Złocień | 48 / 55 | 30 / 12 / 15 / 15 / 20 | 40 / 30 / 40 |
| X94 | Radzikowskiego Osiedle — Salwator | 25 / 24 | 30 / 12 / 15 / 15 / 15 | 40 / 20 / 40 |
| X96 | Os. Na Stoku — Piaski Nowe | 49 / 50 | 30 / 12 / 15 / 15 / 20 | 40 / 30 / 40 |

Nowe linie wykorzystują stanowiska i pętle istniejących autobusów. Wszystkie 282 odcinki, licząc wystąpienia w obu kierunkach, mają w bazie dzienny odcinek autobusowy z tą samą geometrią i czasem przejazdu. Przeszukiwanie dopuszczało tylko następstwa odcinków już przejeżdżane przez autobusy. Po odrzuceniu ulic wykorzystywanych wyłącznie w nocy model znalazł 1261 dwukierunkowych przebiegów. Model przybliżony służył do wyboru kandydatów, a podane wyniki pochodzą z pełnego silnika Transplanu.

Wycofane linie poprzedniego projektu i utracone bezpośrednie relacje:

- **91** Mydlniki Wapiennik SKA P+R — Kliny.
- **76** Rżąka — Kombinat.
- **X35** Górka Narodowa P+R — Wieliczka Kampus.
- **49** Azory — Czyżyny Dworzec.
- **38B** Kombinat — Kliny.
- **45B** Czyżyny Dworzec — Złocień.
- **80** Rżąka — Czerwone Maki P+R.

W każdej porze wszystkie zespoły przystankowe obsługiwane w bazie i w poprzednim wariancie mają obsługę także w nowej sieci. Kontrola grupuje stanowiska według nazwy zespołu i wymaga co najmniej jednego odjazdu na obsługującej je trasie w danej porze. Dotychczasowi pasażerowie wycofanych relacji mogą potrzebować przesiadki.

W dzień przywrócono przebiegi tramwajowe z bazy. Nocą kursują N01, N02 i N03 z poprzedniego projektu. W sobotnią noc N03 kursuje co 30 minut. W autobusach część wzmocnień z poranka przeniesiono na późniejsze godziny. Na wybranych trasach dodano wcześniejsze kursy, a na wspólnych odcinkach zmieniono minuty odjazdu. Szacując możliwe przesiadki podczas układania rozkładu, uwzględniono odległość między stanowiskami. Pomiar końcowy używa sieci pieszej OSM.

## Odtworzenie wyniku

Z katalogu głównego projektu:

```sh
node_modules/.bin/esbuild Optymalizacja/porownaj-siec.ts --bundle --platform=node --format=esm --packages=external --outfile=/tmp/transplan-ocena.mjs
node /tmp/transplan-ocena.mjs Optymalizacja/siec_piec_relacji_fazy.json data/overpass/60868f48d226d284f63d4a239782dd31aade8eb01507bc513b7beb83301aaa8d.json.gz wd_am,wd_mid,wd_pm,wd_eve,we_day,we_late,we_morn,wd_early,wd_night,we_night /tmp/transplan-wyniki.json
```
