# Kamień milowy 1 — Food Cost

Po zalogowaniu i wybraniu restauracji użytkownik otwiera jej panel Food Cost. Wrzuca jednocześnie co najmniej 30 faktur i obserwuje zmiany bez odświeżania strony. Aplikacja sama rozlicza poprawne dokumenty. Użytkownik zajmuje się tylko wyjątkami. W każdej chwili może pobrać raport dla wybranego okresu.

[Aplikacja lokalna](http://127.0.0.1:8765) przetwarza rzeczywiste pliki. [Instrukcja uruchomienia](../README.md) opisuje dostępny zakres. Poniżej opisano docelowe wymagania dla wersji na VPS.

## Jeden ekran pracy

- Nagłówek zawiera nazwę restauracji, daty od i do włącznie, skróty okresów, „Dodaj faktury” oraz „Pobierz PDF”. Domyślnie proponujemy bieżący miesiąc według czasu restauracji. Zmiana daty aktualizuje cały raport. Dane spoza okresu widać w historii importu.
- Na górze widać rzeczywisty food cost, zakupy spożywcze netto, wszystkie zakupy netto i sprzedaż gastronomiczną netto. Obok każdej niedostępnej wartości jest informacja, czego brakuje. W trakcie importu wynik jest oznaczony jako częściowy.
- Wykres zakupów pokazuje kwoty w kolejnych dniach, tygodniach lub miesiącach zależnie od długości okresu. Wykres kategorii pokazuje udział i kwotę netto. Kliknięcie kategorii filtruje listę pozycji. Z niej użytkownik otwiera fakturę i wiersz źródłowy. Podział na kategorie dotyczy zakupów, a nie zużycia.
- Trend rzeczywistego food costu łączy wyłącznie porównywalne okresy z kompletem danych. Luki pozostają widoczne. Porównanie z celem restauracji wyrażamy w punktach procentowych. Kwoty i jednostki są dostępne też bez najechania kursorem.

## Od plików do wyniku

1. Jedno pole przyjmuje wiele plików Excel XLSX, CSV i XML faktur zakupowych z KSeF. Operator może przeciągnąć pliki lub użyć selektora. Wysyłka zaczyna się po wyborze. System zachowuje restaurację wskazaną przy rozpoczęciu. Po przesłaniu plików można zamknąć kartę.
2. Każdy plik przechodzi niezależnie przez odczyt, dopasowanie kolumn, rozpoznanie dokumentów, weryfikację nabywcy, sprawdzenie sum i klasyfikację pozycji. Liczniki plików i faktur są odrębne, ponieważ arkusz może zawierać wiele faktur.
3. Program najpierw używa reguł restauracji i słownika, a przy włączonym AI pobiera sugestie dla nieznanych pozycji. Jednoznaczne, zgodne dokumenty zapisuje automatycznie. Sprzeczne przypisanie restauracji, nieczytelne kwoty, nowa sugestia AI lub niezgodność sum trafiają do kolejki z powodem i działaniem naprawczym.
4. Cała faktura wchodzi do raportu dokładnie raz po rozwiązaniu jej wyjątków. System nie dopisuje fragmentu zakwestionowanej faktury. Identyczną kopię pomija. Porównuje numer KSeF lub zestaw danych nabywcy, dostawcy, numeru dokumentu, daty i wartości. Konflikt między różnymi plikami wymaga wyjaśnienia. Korekta zmienia kwotę o różnicę względem dokumentu źródłowego.
5. Zapis aktualizuje kategorie, historię cen i powiązane okresy. Domyślna data zakupów to data dostawy, a przy jej braku data wystawienia oznaczona w podglądzie. Ponowienie błędnego pliku i cofnięcie importu zachowują historię zmian. Anulowanie udanego importu wycofuje jego wpływ na raport.
6. Widać postęp, liczbę rozliczonych faktur, pominiętych kopii, wyjątków, błędów i dokumentów poza wybranym okresem. Zamiast otwierać wszystkie dokumenty użytkownik może przejść bezpośrednio do kolejki wyjątków.

## Zakres dat i wiarygodność wyniku

Pierwsza wersja przyjmie sprzedaż gastronomiczną netto z raportu XLSX/CSV lub wpisu ręcznego z zakresem dat. Inwentury z Excela albo ręcznie wprowadzone wartości graniczne muszą obejmować ten sam zakres produktów co zakupy. Otwarcie okresu można wziąć z zamknięcia poprzedniego dnia. Spis zbiorczy i szczegóły tego samego spisu liczymy tylko raz.

**Zużycie żywności netto** = stan otwarcia + zakupy żywności po korektach − stan zamknięcia.

**Rzeczywisty food cost** = zużycie żywności netto / sprzedaż żywności netto × 100%.

Przy otwarciu 12 000 zł, zakupach żywności 35 000 zł, zamknięciu 11 000 zł i sprzedaży żywności 120 000 zł zużycie wynosi 36 000 zł, a food cost wynosi 30%. Chemia, paliwo i opakowania są oddzielnymi kategoriami. Straty zawarte w różnicy stanów nie są odejmowane ponownie.

Gdy brakuje spisu na dowolnej granicy, nie ma pokrycia sprzedaży za cały zakres albo sprzedaż jest niedodatnia, procent pozostaje niedostępny. Panel pokazuje zakupy, dostępne dane i konkretny brak. Nie podstawiamy zera, nie dzielimy miesięcznego spisu na dni i nie nazywamy stosunku zakupów do sprzedaży rzeczywistym food costem. Przy brakujących fakturach wynik pozostaje częściowy. Użytkownik potwierdza kompletność źródeł przy zamknięciu okresu.

## Aktualizacje na VPS i PDF

- Django zapisuje paczkę i jej postęp w PostgreSQL. Celery z Redis obsługuje dokumenty w tle z ograniczoną równoległością. Transakcja i ograniczenie unikalności chronią przed ponownym doliczeniem dokumentu.
- Po zatwierdzeniu transakcji serwer wysyła zdarzenie SSE z identyfikatorem restauracji, paczki i wersją raportu. Next.js pobiera aktualny zestaw danych odpowiadający aktywnym filtrom. Po ponownym połączeniu pobiera pełny stan. Zastępczo może okresowo odpytywać API. Proponowany cel to widoczna zmiana do 2 sekund od zapisu przy działającym połączeniu. To cel projektowy, nie pomiar czasu odczytu pliku.
- „Pobierz PDF” utrwala wyświetlaną wersję raportu w chwili kliknięcia. Serwer generuje dokument A4 z nazwą restauracji, datami, godziną, stanem importu, wskaźnikami, wykresami, źródłami wyliczenia i szczegółami z aktywnym filtrem. Późniejsze zdarzenia nie zmieniają pobranego raportu. Braki i pozycje oczekujące są oznaczone także w PDF. Przy braku danych raport pokazuje zakres i przyczynę braku wyniku.
- Dostęp do importów, zdarzeń i raportów jest ograniczony do wybranej restauracji. [Reguły restauracji i AI](restauracje-i-ai.md) oraz [plan interfejsu](frontend.md) uzupełniają ten zakres.

## Kryteria odbioru pierwszego kamienia

| Sytuacja | Oczekiwany efekt |
|---|---|
| 30 poprawnych, rozpoznanych faktur naraz | Jedna operacja, automatyczny zapis wszystkich, rosnący licznik i aktualizacje bez odświeżania. |
| 27 poprawnych, jedna kopia, jeden błąd pliku i jedna nieznana pozycja | W raporcie 27 dokumentów, jedna pominięta kopia i dwa wyjątki. Naprawa obu zwiększa liczbę do 29. |
| Zmiana dat lub restauracji podczas importu | Bieżące filtry i właściwa restauracja mają pierwszeństwo. Wyniki poprzedniego widoku nie nadpisują nowych. |
| Zamknięcie karty po wysłaniu paczki | Praca trwa na VPS. Po powrocie operator widzi bieżące wyniki i wyjątki. |
| Zakres bez spisu końcowego | Są wydatki, kategorie i wskazanie brakującego spisu. Dodanie spisu przelicza wynik. |
| PDF w połowie importu | Zgodność z widokiem w chwili kliknięcia, oznaczenie częściowych danych i postęp paczki. |

Metoda liczenia opiera się na [opisie food costu w gastronomii](https://pos.toasttab.com/blog/on-the-line/how-to-calculate-food-cost-percentage). Mechanizm aktualizacji opisuje [dokumentacja SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events).
