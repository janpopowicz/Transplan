# Publiczna beta na pojedynczym hoście Linux

Konfiguracja zakłada Nginx bezpośrednio przed jednym procesem Node, HTTPS na standardowym porcie i systemd. Wariant domyślny pozwala udostępniać projekty. Ocena jakości jest wyłączona. Dane użytkowników, cache, archiwa i pliki środowiska muszą pozostać poza katalogiem publicznym.

## Przygotowanie wydania

Użyj wersji Node z `.nvmrc` i wykonaj w czystym katalogu źródłowym poniższe polecenia. Test mapy wymaga Chromium lub ustawienia CHROMIUM_PATH.

```sh
npm ci
npm run verify
npm run release:pack
```

Archiwum `releases/transplan.tar.gz` zawiera wyłącznie pliki potrzebne do uruchomienia i utrzymania usługi. Polecenie nie dodaje katalogów roboczych ani archiwów projektów. CI wykonuje testy na push i pull request. Przed wysłaniem do Git sprawdź, czy nowe pliki aplikacji, serwera, testów, skryptów i deploy są w rewizji. Katalog Optymalizacja oraz prywatne dane nie są wymagane przez CI.

## Instalacja na serwerze

1. Przygotuj użytkownika systemowego transplan bez możliwości logowania. Rozpakuj archiwum jako administrator w /opt/transplan i wykonaj tam `npm ci --omit=dev`. Pliki programu powinny być tylko do odczytu dla transplan. Sprawdź ścieżkę Node w jednostkach. Ustaw limity pamięci stosownie do hosta. Przykład przewiduje limit 3 GiB dla procesu.
2. Skopiuj deploy/transplan.env.example do /etc/transplan.env, ustaw właściciela root i tryb 0600. Systemd utworzy /var/lib/transplan. Przygotuj /var/backups/transplan z właścicielem transplan i trybem 0700. Katalog kopii najlepiej umieścić na oddzielnym wolumenie. Zapewnij niezależną szyfrowaną kopię poza hostem. Pliki zawierają projekty i metadane dostępu.
3. Umieść pliki .service i .timer w /etc/systemd/system. Wykonaj `systemctl daemon-reload`, `systemctl enable --now transplan.service` i sprawdź `curl -fsS http://127.0.0.1:3000/ready`. Uruchom pierwszą kopię przez `systemctl start transplan-backup.service`, potem `systemctl enable --now transplan-backup.timer transplan-monitor.timer`.
4. W deploy/nginx.conf zamień transplan.example.org na własną domenę i wskaż certyfikat z automatycznym odnawianiem. Włącz plik w sekcji http, wykonaj `nginx -t`, a po sukcesie przeładuj Nginx. Na zewnątrz udostępnij tylko porty WWW. Nie publikuj Vite. Przed włączeniem HSTS upewnij się, że certyfikat jest poprawny i odnawialny. [Nagłówki HTTP według OWASP](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html) i [limity Nginx](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html).
5. Sprawdź HTTPS, /health, /ready, wczytywanie mapy, utworzenie i usunięcie projektu testowego większego niż 1 MiB. Nagłówek Host musi odpowiadać originowi. TRANSPLAN_TRUSTED_PROXY może wskazywać tylko dokładny adres bezpośredniego proxy nadpisującego X-Real-IP. Na współdzielonym hoście z niezaufanymi lokalnymi procesami pozostaw zmienną pustą lub odizoluj sieć backendu. Konfiguracja nie zakłada CDN. Log dostępu pomija URL, query, IP oraz tokeny. Ogranicz dostęp i retencję logów błędów.
6. Przed otwarciem uzupełnij public/informacje.html o operatora, kontakt i rzeczywiste zasady retencji. Zweryfikuj warunki publikacji danych i dostawców dla swojej instalacji. Dostosuj także stronę wygenerowaną w dist przez ponowny build.

## Mały serwer

Dla małej bety z wyłączoną oceną jakości punktem startowym są 2 vCPU, 4 GB RAM i 40 GB SSD.
Na hoście z 4 GB pozostaw w transplan.service MemoryHigh do 2G i MemoryMax do 3G. Przy 8 GB
można zacząć od 5G i 6G. Zostaw zapas na system i Nginx. Dla importu GTFS wymagany jest
program unzip. Obserwuj czas odpowiedzi podczas odświeżania danych.

Zapis dużego projektu i pobranie nowej rewizji przesyłają całą sieć. Kilkanaście podglądów
zmieniającego się projektu obciąża serwer mocniej niż wiele kart bez aktualizacji.
Sprawdzaj oddzielnie limit aplikacji (domyślnie 1 GiB), wolny dysk i katalog kopii.
Zaplanuj osobny wolumen na archiwa. Przy zmianie serwera przenieś też katalog sieci
i zachowaj tę samą domenę, aby przeglądarki nadal widziały lokalne projekty.

## Kontrola działania

/health sprawdza odpowiedź procesu. /ready sprawdza dostęp do katalogu sieci, strony i katalogu przystanków. Te kontrole nie wykonują obliczeń ani zapytań do zewnętrznych usług. Monitor co pięć minut rejestruje opóźnienie, stan HTTP, wykorzystanie limitów, wolne miejsce i obecność archiwum z ostatnich 36 godzin. Zwraca błąd przy zajęciu 80% budżetu, 85% liczby projektów lub co najmniej 80% dysku lub problemie z kontrolą. Wynik sprawdzisz przez `journalctl -u transplan-monitor.service`. Pamięć i CPU procesu odczytasz przez `systemctl show transplan -p MemoryCurrent -p CPUUsageNSec`. Podłącz OnFailure lub zewnętrzny monitoring do swojego kanału alarmowego.

## Kopie i odtworzenie

Timer o 03:15 wykonuje spójny zrzut pod blokadą zapisów, kompresuje po zwolnieniu blokady i weryfikuje gzip. Rotacja dotyczy tylko plików networks-<czas>.tar.gz w dedykowanym katalogu po udanej kopii. Domyślna retencja wynosi 30 dni. Na serwerze pozostaje pięć ostatnich rewizji projektu. Uprawnienie edycji wygasa po 30 dniach. Profil serwera włącza TRANSPLAN_STORAGE_GUARD=1. Bez tej flagi automatyczne usuwanie pozostaje wyłączone. Co 5 minut proces sprawdza dysk katalogu sieci, budżet i liczbę projektów. Próg 80% dysku lub budżetu blokuje nowe projekty, także jeśli zapis przekroczyłby próg. Wcześniejsze projekty mogą rosnąć do 90% dysku, w granicach wspólnego budżetu. Przy presji na miejsce lub pełnym limicie liczby sieci usuwane są starsze rewizje nieaktywnych od doby sieci, potem najwyżej 10 projektów na cykl po co najmniej 30 dniach bezczynności. Odczyt, w tym odpowiedź 204, odświeża znacznik aktywności maksymalnie raz na 5 minut. Zapis i zmiana uprawnień także chronią projekt. Kopie administracyjne mają niezależną retencję. Przed włączeniem na istniejącym serwerze wykonaj kopię i sprawdź czas modyfikacji current.json oraz access.json. Stare instalacje nie rejestrowały odczytów.

1. Zatrzymaj wszystkie procesy zapisujące i timer kopii. Zachowaj bieżący katalog danych.
2. Rozpakuj zaufane archiwum do nowego pustego katalogu na tym samym wolumenie przez `tar -xzf ARCHIWUM -C NOWY_KATALOG`. Przywróć właściciela transplan i prywatne uprawnienia. Budżet powstanie ponownie przy pierwszej transakcji.
3. Uzgodnij usunięcia i zmiany uprawnień od czasu kopii. Stare archiwum może przywrócić usunięte projekty i stare linki. Sprawdź projekt testowy w izolacji, dopiero potem podmień katalog, uruchom usługę, sprawdź /ready oraz zapis i ponownie uruchom timery. Przy awarii wróć do poprzedniego katalogu.
4. Po awarii sprawdź ewentualne pozostałości .snapshot-*, .deleted-* oraz .partial. Sprzątaj je tylko po sprawdzeniu stanu operacji. Po ręcznej zmianie katalogów przelicz budżet według README.

## Analiza porównawcza

Na maszynie z oryginalnym wycinkiem wykonaj `npm run freeze:quality`, a po kompilacji `npm run test:frozen`. Przenieś osobno data/reference/walking.json.gz na host poza dist. Włącz TRANSPLAN_FROZEN_WALKING i TRANSPLAN_QUALITY=1 wyłącznie tam, gdzie analiza ma być dostępna. Przed publicznym uruchomieniem obliczeń ogranicz dostęp do /api/network-quality na proxy albo uruchom osobną instancję wewnętrzną. Obecny limit jednego zadania na proces nie zapewnia kolejki. Przy wielu instancjach kieruj status i start na tę samą instancję. Zmiana zmiennych wymaga restartu usługi.
