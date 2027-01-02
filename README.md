# GastroBiznes360

**GastroBiznes360 pomaga właścicielom i menedżerom restauracji kontrolować wydatki, rozliczać rzeczywisty food cost i porównywać wyniki w czasie.** Łączy faktury, inwentury i dane o sprzedaży, żeby łatwiej ustalić, ile kosztowało zużycie produktów i które zakupy warto przeanalizować.

![Strona główna GastroBiznes360 z dostępem do restauracji, porównań i receptur](docs/screenshots/strona-glowna.webp)

_Zrzuty ekranu przedstawiają przykładowe dane._

## Food cost i porównanie okresów

Wybierz restaurację i zakres dat. Panel pokazuje zakupy netto, w tym spożywcze, sprzedaż spożywczą oraz koszty spożywcze. Na wykresach widać, kiedy zmieniły się wydatki i które kategorie mają w nich największy udział. Możesz porównać dwie połowy miesiąca, ten sam miesiąc rok wcześniej albo kilka własnych zakresów.

Rzeczywisty food cost uwzględnia zapas na początku i na końcu okresu oraz sprzedaż spożywczą netto. Aplikacja rozlicza bar i napoje osobno. Jeśli brakuje danych potrzebnych do wyliczenia wskaźnika, nadal widzisz kwoty dostępne z faktur i informację o tym, czego brakuje.

![Panel Food cost ze wskaźnikiem procentowym i wykresami zakupów](docs/screenshots/food-cost.webp)

## Faktury i ceny zakupowe

Dodawaj faktury pojedynczo lub w paczkach i opcjonalnie pobieraj je z KSeF. Aplikacja grupuje wydatki według kategorii i wskazuje dokumenty wymagające sprawdzenia. W zestawieniu zakupów możesz przejść od kategorii do produktu, sprawdzić ilości, ceny jednostkowe i kwoty netto oraz dotrzeć do faktury źródłowej.

![Zestawienie produktów z ilościami, cenami jednostkowymi i wartościami netto](docs/screenshots/faktury.webp)

## Receptury w kilku lokalach

Prowadź wspólną bibliotekę dań, sosów i innych składników przygotowywanych w kuchni. Karta receptury zawiera zdjęcie, gramatury, liczbę porcji i sposób przygotowania. Ten sam sos możesz wykorzystać w kilku daniach, a wybrane receptury udostępnić restauracjom, które z nich korzystają.

![Karta receptury z liczbą porcji, gramaturami i sposobem przygotowania](docs/screenshots/receptury.webp)

## Raporty i dostęp zespołu

Z jednego konta możesz obsługiwać kilka restauracji. Każdy lokal ma własne dokumenty i wyniki, a pracownicy widzą dane zgodnie z przyznanymi uprawnieniami. Podsumowania, raporty szczegółowe i rejestr dokumentów możesz zapisać jako PDF z nazwą restauracji i wybranym okresem.

## Raporty w ChatGPT

Po połączeniu konta z wtyczką gastroBiznes360 możesz zapytać o wyniki wybranej restauracji wprost w rozmowie. Wtyczka odczytuje podsumowania tylko dla restauracji, do których masz dostęp.

> Jaki był food cost Bistro Przykładowego w listopadzie 2026 i ile wyniosły zakupy spożywcze w drugiej połowie miesiąca?

Więcej o pracy z dokumentami i wynikami przeczytasz w [przewodniku po rozliczaniu food costu](docs/food-cost.md).
