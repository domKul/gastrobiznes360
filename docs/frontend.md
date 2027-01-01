# Interfejs GastroBiznes360

[Powrót do README](../README.md)

## Nawigacja

Po zalogowaniu otwiera się strona główna z motywem kuchni. Panel boczny ma wspólną bibliotekę **Receptury** nad listą restauracji. Pod logo widać imię i nazwisko zalogowanej osoby. Jeśli profil jest pusty, pojawia się login.

Pod animacją znajdziesz skróty do porównania okresów, Food costu i biblioteki receptur. Porównanie i Food cost otwierają dane wskazanej restauracji.

- **Restauracja.** Strzałka rozwija lub zwija wszystkie opcje lokalu. Zębatka obok strzałki prowadzi do ustawień KSeF dla ról administracyjnych.
- **Food cost.** Kliknięcie nazwy otwiera raport. Strzałka obok rozwija lub zwija **Faktury**, **Do sprawdzenia** i **Dodaj faktury**. Receptury konkretnego lokalu są dostępne w jego menu.
- **Moje konto.** Użytkownik może zmieniać imię, nazwisko i hasło oraz odczytać login. Zapis imienia i nazwiska aktualizuje podpis pod logo. Administrator systemu ma tutaj link do panelu administracyjnego.
- **Telefon.** Panel otwiera przycisk **Restauracje**. Na komputerze panel można zwinąć albo przenieść na drugą stronę.

## Wygląd i interakcje

- Przejście po poprawnym zalogowaniu używa animacji płomieni. Aplikacja uwzględnia systemowe ustawienie ograniczenia ruchu. Powiadomienia po operacjach znikają po około dwóch sekundach. Komunikaty wymagające działania pozostają przy formularzu lub dokumencie.
- Wykresy w Food cost pokazują kwoty netto i etykiety serii. Krótsze okresy można odczytać dziennie lub narastająco, a okresy dłuższe niż 120 dni także według miesięcy. Szczegóły stanów magazynu można rozwinąć bez opuszczania raportu.
- Stan importu jest pobierany z API. Aktywny widok sprawdza dane częściej podczas importu niż w spoczynku. Wybrany lokal i jego zakres raportu są zapamiętywane w przeglądarce. Odpowiedź dla poprzedniego widoku nie zastępuje danych aktualnego.
- PDF korzysta z osobnego widoku drukowania i stylów wydruku. Aplikacja zapamiętuje zestaw danych podczas otwierania okna wydruku, żeby aktualizacja tła nie zmieniła raportu w tym momencie.

## Gdzie rozwijać poszczególne widoki

| Plik | Odpowiedzialność |
| --- | --- |
| [page.tsx](../frontend/app/page.tsx) | Logowanie, stan aplikacji, zakres dat, import, podgląd dokumentów i formularze. |
| [workspace.tsx](../frontend/app/workspace.tsx) | Panel nawigacji, restauracje, konto i strona główna. |
| [data.ts](../frontend/app/data.ts), [charts.tsx](../frontend/app/charts.tsx), [food-costs.tsx](../frontend/app/food-costs.tsx) | Pobieranie danych, wyliczenia okresu, wykresy i objaśnienie kosztów. |
| [reporting.py](../backend/reporting.py), [purchase-product-list.tsx](../frontend/app/purchase-product-list.tsx) | Sumowanie wydatków, filtrowanie i stronicowanie rejestru, grupowanie produktów i przejście do faktury. |
| [recipes.tsx](../frontend/app/recipes.tsx), [ksef.tsx](../frontend/app/ksef.tsx) | Biblioteka receptur i konfiguracja KSeF. |
| [print-report.tsx](../frontend/app/print-report.tsx) | Trzy warianty wydruku i metadane raportu. |

Next.js generuje statyczny frontend przy budowie obrazu Docker. React obsługuje interakcje i wywołania API w przeglądarce. Style są w plikach CSS obok komponentów. Wykresy korzystają z SVG, a animacje z CSS.
