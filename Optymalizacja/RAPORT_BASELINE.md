# Sieć bazowa – stan roboczy

Plik: `baseline_roboczy.json`  
Punkt wyjścia: `do_roboty.json`  
Stan opracowania: 27 listopada 2026 r.

## Korekta torowiska z 22 grudnia 2026 r.

Usunięto pięć projektowych odcinków torów przy ul. św. Gertrudy i Stradomskiej oraz oznaczenie budowy przypisane do jednego z nich. Po wznowieniu ruchu 14 grudnia aktualny wycinek OSM używany przez edytor zapewnia ciągłość torów w obie strony, razem z połączeniami na krańcach. Geometria linii, stanowiska, czasy przejazdu, częstotliwości i fazy odjazdów pozostały zgodne z wersją z 27 listopada. [Komunikat ZTP 2287/2026](https://ztp.krakow.pl/kmk/komunikaty/2287-2026), [odcinek toru w OSM](https://www.openstreetmap.org/way/1300688904)

Poprzednią bazę zachowano w `checkpointy/41-przed-usunieciem-torow-sw-gertrudy.json`. Ponowne obliczenie na zamrożonym wycinku pieszym z 26 listopada dało identyczne wyniki we wszystkich dziesięciu okresach. `porownaj-siec.ts` potwierdził indeks 100 i 358,9989 km² ważonych ludnością w porannym szczycie (6:00–9:00) oraz indeks 100 i 323,9469 km² w sobotę (10:00–19:00). Zmiana kosztu wyniosła 0% w dzień roboczy i w sobotę.

Celem jest układ stały z uwzględnieniem zmian sieci wprowadzonych 26 września 2026 r., ale bez wskazanych objazdów remontowych. Dokument wynikowy jest wersją roboczą: część tras oparto na imporcie GTFS, a nie każdą relację i każdy wariant udało się potwierdzić niezależnie. Nie jest to rozkład jazdy do planowania rzeczywistej podróży.

## Najważniejsze zmiany

- Usunięto linie tramwajowe zastępcze 49, 70, 71, 72, 74, 75, 76 i 78 oraz autobusowe 704, 708 i 714.
- Przywrócono lub przebudowano stałe trasy tramwajów 2, 4, 6, 8, 10, 13, 14, 18, 19, 20, 24 i 64; 24 poprawiono według wskazania użytkownika przez Teatr Słowackiego, Starowiślną, Kabel i Nowosądecką; 664 zachowano dla nocy, w których nie założono kursowania 64. Uwzględniono stałe zmiany po uruchomieniu trasy do Mistrzejowic.
- W rejonie Bronowic poprawiono m.in. 101, 108, 120, 126, 164, 172, 199, 572, 601, 664 i wybrane krańce linii aglomeracyjnych. Linię 502 skierowano do Os. Podwawelskiego zgodnie ze stałą trasą ogłoszoną przez MPK.
- Przywrócono Wieliczkę Kampus dla 204, 224, 244, 304 i 904; 156 i 233 wytrasowano przez stałe stanowiska na Wronach, 158, 605 i wariant 123A przez Zajezdnię Płaszów i Biskupińską, 171 i 271 przez stałe stanowiska w Kościelnikach, a 198 przez Zakole i Szpital Okulistyczny.
- Uzupełniono 208 brakujących przystanków z lokalnego archiwum GTFS poza pierwotnym obszarem importu i odtworzono ucięte końcowe odcinki szeregu linii aglomeracyjnych. Warianty 7, 123, 269 i 310 rozdzielono także według odjazdów z archiwum GTFS.
- Na prośbę użytkownika usunięto warianty 16A i 238C. Wpis 16 zachowuje odjazdy wariantu do Pleszowa; nie przenoszono do niego kursów wcześniej zapisanych dla 16A.
- Z tras usunięto tymczasowe stanowiska Łempickiego 71/72. Nie usuwano całego katalogu nieużywanych przystanków, bo jest on częścią danych projektu; sam numer stanowiska z przedziału 7x/8x nie dowodzi, że jest ono tymczasowe.
- Na podstawie zgody użytkownika zmieniono tryb istniejącego Plac Inwalidów 02 i dodano zatwierdzone przystanki lokalne. Teatr Bagatela 03 i przystanki Wrony, Płaszowa i Kościelnik zlokalizowano na podstawie danych OSM; Wieliczkę Kampus 01 na podstawie danych historycznych.

## Ograniczenia i rzeczy wymagające dalszego sprawdzenia

- Zgodnie z decyzją użytkownika odległych objazdów aglomeracyjnych nie poprawiano tylko dlatego, że GTFS wskazuje lokalny remont. W szczególności 268, 278 i 288 zachowują objazd przez Modlniczkę Trzcie 71. W danych pozostają też inne odcinki aglomeracyjne wynikające z GTFS, np. w rejonie Libertowa.
- W liniach mogą istnieć niewyodrębnione rzadsze warianty. Szczegółowe odjazdy 123/123A zachowują podział według archiwalnego GTFS, jednak po przywróceniu stałej trasy czasy przejazdu mogą się zmienić.
- Bronowice Małe 06 ustawiono zgodnie z nazwanym stanowiskiem w OSM. Wieliczka Kampus 01 pochodzi z historycznych danych, które należy skonfrontować z końcową organizacją pętli.
- Brakujące odcinki geometrii utworzono z dostępnej sieci dróg i torów OSM; dla dróg algorytm nie modeluje wszystkich zakazów skrętu i jednokierunkowości. Przebiegi odcinków i czasy przejazdu wymagają kontroli w terenie lub na szczegółowych danych organizacji ruchu.
- Takty części odtwarzanych i zawieszonych linii są szacunkowe; nie należy traktować ich jako oficjalnego rozkładu. Dla zmienianych linii usunięto nieadekwatne do nowej trasy szczegółowe rozkłady GTFS. Pozostałe odjazdy i takty pochodzą z importowanych dni i nie stanowią jednolitego, zweryfikowanego rozkładu dla całej sieci.
- Zgodność struktury i spójność odcinków nie potwierdzają, że cała sieć jest wolna od objazdów ani że wszystkie istniejące lub zawieszone linie i warianty zostały uwzględnione.

## Kontrola i odtworzenie

Plik przechodzi walidator `parseProposal` aplikacji: 241 wpisów linii i wariantów (27 tramwajowych, 214 autobusowych), 46 przystanków lokalnych i 3472 wpisy pozostałych przystanków. Sprawdzono istnienie odwołań do przystanków, kolejność odcinków względem list przystanków oraz dużą rozbieżność między końcami geometrii a przystankami. Żaden sprawdzony koniec nie był oddalony od swojego przystanku o ponad 200 m. To nie zastępuje kontroli zgodności całego przebiegu z ruchem drogowym.

Oryginalny `do_roboty.json` pozostawiono bez zmian; jego kopia znajduje się w `checkpointy/00-oryginal.json`. Kolejne punkty kontrolne są w katalogu `checkpointy`, a ostatni pełny, czytelnie sformatowany zapis to `40-poprawa-24-usuniecie-16A-238C.json`. Plik wynikowy jest zapisany w postaci zwartej, aby zmieścił się w limicie wielkości żądania aplikacji.

## Zmiany do uwzględnienia przy następnej aktualizacji

Stan sprawdzenia na 22 grudnia 2026 r.

- Od 5 grudnia rozkład stały przewiduje takt 10 minut na liniach 1, 3, 8 i 20 w soboty oraz w dni świąteczne mniej więcej od 10:00 do 19:00. Linie 8 i 20 wciąż są zawieszone z powodu przebudowy przy Teatrze Bagatela. Wzmocnienie linii zastępczej 78 dotyczy układu remontowego. [Komunikat ZTP 2267/2026](https://ztp.krakow.pl/kmk/komunikaty/2267-2026), [komunikat ZTP 2288/2026](https://ztp.krakow.pl/kmk/komunikaty/2288-2026)
- Linia 12 kursuje co 10 minut również w niedziele i święta od 9:00 do 20:00. Taki przedział obowiązywał już w soboty, którymi model obecnie przybliża weekend. [Informacja ZTP o zmianach weekendowych](https://ztp.krakow.pl/wszystkie-aktualnosci/kmk/tramwaje-co-10-minut-takze-w-weekendy-wzmacniamy-kolejne-linie.html)
- Od 14 grudnia linie 1 i 18 kursują w dni powszednie co 7,5 minuty. Zweryfikuj tę zmianę przy aktualizacji dni roboczych. [Komunikat ZTP 2287/2026](https://ztp.krakow.pl/kmk/komunikaty/2287-2026)

Przy aktualizacji zachowaj godziny graniczne. Linie 1 i 3 mają w bazie konkretne odjazdy w `gtfsSchedule`, więc ich weekendowe kursy trzeba zaktualizować razem z deklarowanym taktem. Linie 8 i 20 mają już 10 minut w okresie `we_day`. Sprawdź kursy przy granicach okresów względem przedziału 10:00–19:00.

## Źródła

- [MPK: stałe zmiany od 26 września 2026](https://mpk.krakow.pl/artykul/3054/rozklady-jazdy).
- [MPK: zestawienie remontowych zmian tramwajowych i autobusowych](https://mpk.krakow.pl/announcement/153).
- [MPK: objazd ulicy Wrony](https://mpk.krakow.pl/announcement/206).
- [MPK: objazd ulicy Obrońców Modlina](https://mpk.krakow.pl/announcement/201).
- [MPK: objazd linii 198 na ul. Kantorowickiej](https://mpk.krakow.pl/announcement/187).
- [Urząd Miasta: objazd w Kościelnikach](https://krakow.pl/dzielnica_xviii_nowa_huta/296227%2C2332%2Ckomunikat%2Croboty_w_koscielnikach__zmiany_w_kursowaniu_linii_171_i_271.html).
- [Urząd Miasta: tymczasowe przystanki Łempickiego](https://krakow.pl/aktualnosci/294886%2C1912%2Ckomunikat%2Curuchomienie_tymczasowych_przystankow_na_al__solidarnosci.html).
- [Historyczna lokalizacja Wieliczka Kampus 01](https://www.m.rozkladzik.pl/krakow/map.html?t=11770).
- Lokalne archiwa GTFS, pliki map referencyjnych użytkownika oraz dane [OpenStreetMap](https://www.openstreetmap.org/).
