# GastroBiznes360 — plan interfejsu

Po zalogowaniu użytkownik trafia na ekran „Moje restauracje”. Wybór restauracji otwiera jej [panel Food Cost](food-cost.md). To pierwszy kamień milowy. Obejmuje import minimum 30 faktur naraz, automatyczną aktualizację wykresów, daty od i do oraz eksport bieżącego widoku do PDF. Szczegóły przechowywania dokumentów i reguł opisuje [plan restauracji i AI](restauracje-i-ai.md).

## Pierwszy projekt interakcji

Na ekranie wyboru każda restauracja ma własne zdjęcie lub monogram, nazwę, adres i liczbę dokumentów wymagających uwagi. Po kliknięciu karty jej znak płynnie przesuwa się do nagłówka panelu. Obok nazwy pozostaje przełącznik restauracji. Przycisk „Wstecz” przywraca przewinięcie listy i zaznaczoną kartę.

W panelu użytkownik może przejść od łącznej kwoty do konkretnej pozycji na fakturze. Na przykład wybiera miesiąc, klika „Chemia gospodarcza” na wykresie wydatków, a następnie otwiera fakturę obok przefiltrowanej tabeli. Zamknięcie podglądu zachowuje miesiąc, filtr i miejsce w tabeli. Na telefonie szczegóły otwierają się na pełnym ekranie.

## Proponowane technologie i podział kodu

| Obszar | Rozwiązanie | Zastosowanie |
|---|---|---|
| Strony i nawigacja | Next.js, React, TypeScript | Wspólny układ panelu i osobne adresy restauracji. Interaktywne elementy jako komponenty klienckie. |
| Wygląd | CSS z własnymi zmiennymi i CSS Modules | Typografia, siatka, odstępy, kolory, motywy i stany elementów. Jedna zmiana stylu obejmuje wszystkie moduły. |
| Ruch | CSS i Motion for React | CSS do prostych zmian stanu. Motion do przejść między widokami, animacji układu i gestów. |
| Wykresy | SVG i React, biblioteka wykresów do dobrania przy pierwszym raporcie | Własne etykiety, zaznaczenia, podpowiedzi i połączenie z tabelą. |
| Dane | API Django | Odczyt gotowych kwot i wyników obliczeń. Frontend odpowiada za prezentację, wybór i filtrowanie. |

W katalogu `frontend/src` proponujemy rozdzielić `app` (strony i nawigacja), `ui` (wspólne elementy), `styles` (motywy i typografia), `motion` (ustawienia przejść) i `features` (restauracje, import, raporty). Pozwoli to projektować kolejne warianty wyglądu na tych samych danych.

## Zasady animacji

| Zdarzenie | Proponowany efekt | Czas wyjściowy |
|---|---|---|
| Wskazanie przycisku lub pola | Zmiana tła i obramowania, natychmiastowe oznaczenie fokusu klawiatury | 120 ms |
| Wybór restauracji | Przejście znaku z karty do nagłówka, pojawienie się nowego widoku | 300 ms |
| Zmiana miesiąca | Płynna zmiana słupków, natychmiastowe pokazanie dokładnych kwot | 220 ms |
| Otwarcie faktury | Wysunięcie podglądu i przeniesienie fokusu do jego nagłówka | 200 ms |
| Import dokumentów | Zmiana statusu po otrzymaniu informacji z serwera | Zależnie od przebiegu importu |

- Zmiana restauracji natychmiast usuwa poprzednie kwoty z widoku. Identyfikator restauracji jest częścią adresu i kluczy pamięci podręcznej. Spóźniona odpowiedź z poprzedniego panelu nie może zastąpić bieżących danych.
- Przy włączonym ograniczeniu ruchu pomijamy przesuwanie, skalowanie i animację wykresów. Klawiatura i dotyk zapewniają te same działania co mysz. Wartości wykresu są dostępne też w tabeli.
- Nie animujemy każdego wiersza dużej inwentury. Biblioteki wykresów ładujemy na ekranach raportów. Przy dłuższym imporcie pokazujemy bieżący etap, a procent tylko wtedy, gdy znamy postęp.

## Kolejność projektowania

1. Makieta wyboru restauracji i jej panelu na komputerze i telefonie. Na niej ustalimy kierunek wizualny, kolory, typografię i tempo ruchu.
2. Wspólne komponenty nawigacji, formularzy, tabel i paneli bocznych ze stanami ładowania, błędu i braku danych.
3. Przejście od kategorii na wykresie do wiersza faktury i powrót z zachowaniem filtrów.
4. Import dokumentów z podglądem danych, rozpoznanych kolumn i pozycji do poprawy.

## Dokumentacja

- [Next.js — komponenty serwerowe i klienckie](https://nextjs.org/docs/app/getting-started/server-and-client-components)
- [Motion — animacje układu](https://motion.dev/docs/react-layout-animations) i [ograniczenie ruchu](https://motion.dev/docs/react-accessibility)
