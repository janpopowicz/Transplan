# Plan publicznej bety

1. Rozdzielić trwałe i przejściowe błędy synchronizacji. Sprawdzić liczbę ponowień, obsługę Retry-After i odczyty przez zaufane proxy.
2. Dodać kopie IndexedDB i możliwość pobrania szkicu po awarii. Zachować odczyt starych zapisów i sygnalizować błędy.
3. Domyślnie zamknąć kosztowne analizy w serwerze produkcyjnym. Zachować lokalny tryb obliczeń i przetestować obie konfiguracje.
4. Przygotować HTTPS, izolację procesu, kontrolę gotowości, monitoring, rotację kopii i usuwanie przez właściciela. Odtworzyć kopię w osobnym katalogu.
5. Oddzielić artefakty od źródeł. Uruchamiać kompilację i testy w CI z czystej instalacji.
6. Udostępnić w interfejsie zasady przechowywania, listę dostawców danych i metodologię przed wysłaniem projektu.
7. Zweryfikować zamrożony zestaw porównawczy, oddzielić analizę bieżącą od porównawczej i sprawdzić odrzucanie niezgodnych danych.

Weryfikacja końcowa obejmuje testy jednostkowe, produkcyjne i Chromium. Publikacja na serwerze wymaga domeny, certyfikatu, trwałego wolumenu i miejsca na kopie.
