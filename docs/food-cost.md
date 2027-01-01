# Food cost, faktury i inwentury

[Powrót do README](../README.md)

## 1. Dodaj dokumenty do właściwej restauracji

1. Otwórz **Restauracja → Food cost → Dodaj faktury**. Przeciągnij pliki albo wybierz je z dysku.
2. Możesz przesłać do 250 dokumentów naraz. Limit wynosi 15 MB na plik i 100 MB na paczkę. Obsługiwane są PDF KSeF z warstwą tekstową, XML KSeF w PLN, XLSX, CSV oraz ZIP.
3. Po wysłaniu paczki odczyt wykonuje się w tle. **Wyniki ostatniego importu** pokazują statusy dokumentów. Liczba rozliczonych faktur może być inna niż liczba plików w ZIP-ie. Jeden skoroszyt może zawierać wiele faktur. W paczce mogą też znaleźć się duplikaty, inwentury, raporty POS lub dokumenty do sprawdzenia.
4. W **Faktury** użyj filtrów rodzaju dokumentu, kategorii i okresu. W rejestrze możesz pobrać oryginał. Tryb usuwania pozwala zaznaczyć pojedyncze dokumenty albo wszystkie pozycje z bieżącej listy. Zaznaczenie wszystkich wymaga dodatkowego potwierdzenia.

### Co sprawdza automat

- **Wielokartkowy Excel.** Import szuka rozpoznawalnych nagłówków i czyta arkusze osobno. W tabeli zakupowej potrzebne są dane pozwalające odczytać datę, numer dokumentu, nazwę pozycji i kwotę netto. Arkusze bez rozpoznawalnego układu zgłasza do sprawdzenia.
- **Kierunek faktury.** NIP restauracji porównywany jest z NIP-em sprzedawcy i nabywcy. Gdy nie da się ustalić kierunku, wybierz zakup albo sprzedaż w szczegółach dokumentu.
- **Duplikaty i przypisanie.** System sprawdza kopie plików i tożsamość rozpoznanych faktur. Ten sam numer u tego samego dostawcy z różną kwotą wymaga wyjaśnienia. Faktura wykorzystana w innym lokalu lub dokument pasujący do wspólnego NIP-u mogą wymagać potwierdzenia.
- **Kategorie i sumy.** Braki mają wyróżnione pola i filtr pozycji bez kategorii. Przy obsługiwanej rozbieżności sum UI pozwala jawnie potwierdzić rozliczenie według odczytanych pozycji. Odczyt w kolejce lub pozycja wymagająca decyzji może oznaczać, że wynik okresu jest częściowy.

## 2. Przypisz inwentury

Dodaj XLSX przez formularz importu. Po rozpoznaniu wybierz okres oraz typ inwentury.

| Typ | Rola w rozliczeniu |
| --- | --- |
| Początkowa | Dostarcza wartość zapasu spożywczego na otwarcie okresu. |
| Śródokresowa | Jest widoczna w stanach magazynu danego okresu i służy do porównania spisów. |
| Końcowa | Dostarcza wartość zapasu spożywczego na zamknięcie okresu. Zamknięcie jednego dnia może być otwarciem kolejnego. |

Podgląd pokazuje wycenę według arkuszy i grup, łączną wartość magazynu oraz część spożywczą. Program korzysta z podanej wartości netto albo dostępnej ilości i ceny. Pozycje bez wyceny są oznaczane. Rozpoznane arkusze zbiorcze mogą zostać pominięte, by wartość szczegółów nie weszła do sumy drugi raz. Dla nowego układu arkusza porównaj podgląd z sumą wejściową przed rozliczeniem.

Po zmianie zakresu dat program szuka spisów odpowiadających nowym granicom. Stan całego miesiąca nie jest automatycznie rozdzielany na tygodnie.

## 3. Uzupełnij sprzedaż spożywczą netto

Aplikacja wybiera dostępne źródło w tej kolejności.

1. **Raport sprzedaży POS w CSV lub XLSX.** Podaj jeden wiersz na dzień. Przykładowe nagłówki to `Data` i `Sprzedaż spożywcza netto`. Kwota powinna dotyczyć produktów spożywczych po wyłączeniu baru i napojów. Gdy raporty obejmują ten sam dzień, używany jest ostatni dostępny wpis.
2. **Dane okresu.** Wpisz sprzedaż netto dla dokładnie wybranego zakresu, gdy źródłem jest inne zestawienie.
3. **Rozliczone faktury sprzedażowe.** Jeśli nie ma danych POS ani ręcznych, program wykorzysta sklasyfikowane pozycje spożywcze. Sprawdź, czy faktury obejmują całą sprzedaż lokalu. Sprzedaż paragonowa może wymagać osobnego raportu POS.

## 4. Odczytaj wynik i prześledź wydatki

**Koszty spożywcze** = stan początkowy spożywczy + zakupy spożywcze netto − stan końcowy spożywczy.

**Rzeczywisty food cost** = koszty spożywcze ÷ sprzedaż spożywcza netto × 100%.

Przykład. Stan początkowy wynosi 12 000 zł, zakupy 35 000 zł, stan końcowy 11 000 zł, a sprzedaż 120 000 zł. Koszty spożywcze wynoszą 36 000 zł, a food cost **30%**. Bez stanów granicznych **Koszty spożywcze z faktur** pokazują kwotę zakupów. Jeśli wynik opiera się na niepełnych danych, przeczytaj oznaczenie i szczegóły w **Dane okresu**.

**Różnica kosztów i zakupów** to koszty spożywcze minus zakupy spożywcze. W przykładzie wynosi **1 000 zł**, ponieważ zapas zmalał. Wynik ujemny oznacza wzrost wartości zapasu. Wskaźnik jest dostępny po uzupełnieniu obu stanów magazynu.

- **Zakupy w czasie** pokazują przebieg zakupów narastająco lub w przedziałach czasu. Przy zakresie dłuższym niż 120 dni podział jest miesięczny. **Struktura wydatków** pokazuje podział kwot netto z faktur. Inwentury wpływają na rozliczenie kosztów spożywczych i procent, a wykresy zakupów pokazują faktury.
- **Pozycje zakupowe** grupują produkty według nazwy i jednostki z dokumentów. Umożliwiają porównanie ilości, łącznej wartości, średniej ceny i cen na poszczególnych fakturach. Średnia korzysta z pozycji zakupowych z podaną dodatnią ilością. Korekty zmieniają łączną wartość, lecz nie są dodawane do średniej ceny i liczby kupionych jednostek.
- Różnica między stanami obejmuje także ewentualne straty. Sam wskaźnik nie wskazuje ich przyczyny. Do sprawdzenia skoku wydatków wykorzystaj kategorię, produkt i faktury źródłowe.
- Przycisk **Porównaj okresy** zestawia wybrany zakres z analogicznym okresem poprzedniego roku. Możesz zmienić daty i dodać kolejne zakresy. Porównanie obejmuje zakupy, koszty, sprzedaż spożywczą i food cost.

## 5. Zapisz PDF

Wybierz **PDF**, a następnie podsumowanie, raport szczegółowy lub rejestr dokumentów, zależnie od widoku. W oknie drukowania wybierz **Zapisz jako PDF**. Wydruk używa danych i filtrów bieżącego widoku. W nagłówku widnieją restauracja, okres oraz imię i nazwisko osoby generującej raport, jeśli są uzupełnione w **Moim koncie**.
