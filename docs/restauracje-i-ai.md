# GastroBiznes360 — jedno konto, wiele restauracji

Plan pierwszej wersji aplikacji webowej na VPS. Jedna osoba obsługuje wiele restauracji. Każda restauracja ma własny panel, dokumenty, kategorie, magazyny, receptury, raporty i ustawienia AI. Dane nabywcy, w tym NIP, są częścią ustawień restauracji. Kilka restauracji może korzystać z tych samych danych rozliczeniowych.

Pierwszym kamieniem milowym jest [Food Cost](food-cost.md). Zobacz też [plan interfejsu i animacji](frontend.md).

## Od logowania do importu

1. Operator loguje się adresem e-mail i hasłem. Pierwsze konto zakłada administrator podczas konfiguracji. Publiczna rejestracja jest wyłączona. Warto włączyć dodatkowy kod z aplikacji uwierzytelniającej, bo jedno konto ma dostęp do wszystkich restauracji.
2. Na ekranie „Moje restauracje” operator widzi nazwy, adresy i liczbę dokumentów do sprawdzenia. Może wybrać „Dodaj restaurację” albo otworzyć istniejący panel. Nazwa restauracji jest widoczna w nagłówku i przy zatwierdzaniu importu.
3. Operator dodaje dokumenty. Każdy import od razu otrzymuje identyfikator restauracji. Zmiana restauracji w drugiej karcie przeglądarki nie zmienia właściciela importu.
4. Dla faktury zakupowej program porównuje NIP nabywcy z danymi rozliczeniowymi restauracji. Przy niezgodności wstrzymuje zatwierdzenie i proponuje pasujące restauracje. Jeśli NIP jest wspólny lub go brakuje, operator potwierdza wybór restauracji. Program sprawdza też, czy ta sama faktura nie została już rozliczona w innej restauracji na tym koncie.
5. Dla inwentury operator potwierdza restaurację, datę spisu i zakres arkuszy. Program wskazuje możliwe powtórzenia między zestawieniem zbiorczym i szczegółami. Puste pole ilości pozostaje brakiem danych.
6. Poprawne, jednoznaczne faktury system zatwierdza automatycznie i aktualizuje raporty na żywo. Tylko wyjątki wymagają decyzji operatora. W podglądzie operator widzi źródło dopasowania, może poprawić kategorię i wybrać „Tylko ten wiersz” lub „Zapamiętaj dla tej restauracji”.

## Jak działa klasyfikacja

| Kolejność | Źródło decyzji | Działanie |
|---|---|---|
| 1 | Reguła wybranej restauracji | Dopasuj po dostawcy i kodzie towaru lub potwierdzonej nazwie z wariantem opakowania. Konflikt wymaga sprawdzenia. |
| 2 | Wbudowany słownik | Zaproponuj kategorię na podstawie pełnej nazwy i marki. Wspólny słownik zawiera tylko reguły ogólne. |
| 3 | AI włączone dla restauracji | Wyślij tylko nierozpoznane, unikalne opisy z bieżącego importu. Zwróć propozycję do oceny. |
| 4 | Brak rozstrzygnięcia | Pokaż „Do sprawdzenia”. Operator może wybrać kategorię ręcznie lub zostawić import jako szkic. |

Przykładowo „MLECZKO CIF 750 ML” trafia do chemii gospodarczej, a „MLECZKO KOKOSOWE 400 ML” do żywności. Skrót „ML. 400” pozostaje do sprawdzenia. Rozpoznanie kategorii nie wystarcza do połączenia dwóch produktów w magazynie. Do porównania cen potrzebne są jeszcze właściwy wariant i przelicznik jednostek.

Jeśli restauracja A rozlicza mleko do kawy jako koszt baru, a restauracja B włącza je do kosztu kuchni, każda zachowuje własną regułę. O wliczeniu kategorii do food costu decydują ustawienia restauracji. Program sumuje kwoty z faktur, rozlicza korekty i oddziela zakupy od wartości spisu. Procent rzeczywistego food costu wymaga też stanów początkowych i końcowych oraz sprzedaży za ten sam okres.

## Integracja z AI na VPS

- Proponowany wariant wykorzystuje jeden klucz projektu OpenAI API przechowywany jako sekret backendu na VPS. Restauracje mają własny przełącznik AI, domyślnie wyłączony, i osobne liczniki użycia. Operator korzysta wyłącznie z logowania do GastroBiznes360.
- Backend wysyła losowy identyfikator wiersza, oczyszczoną nazwę, ewentualnie jednostkę i listę dozwolonych kategorii. Pomija całe pliki, NIP, dane kontaktowe, kwoty i numery faktur. Opisy zawierające dane osobowe, których nie da się bezpiecznie usunąć, pozostają do ręcznej oceny. Jedno zapytanie obejmuje jedną restaurację.
- Model może wskazać identyfikator kategorii z listy albo brak rozstrzygnięcia. Backend odrzuca obce identyfikatory i niekompletne wyniki. AI nie ma dostępu do bazy ani możliwości zatwierdzania dokumentów. Poprawki zapisuje aplikacja osobno dla każdej restauracji.
- Dla zapytań do Responses API ustawiamy `store: false`. Nadal mogą obowiązywać zasady retencji dzienników monitorowania nadużyć. Przed włączeniem funkcji panel pokazuje zakres wysyłanych danych.
- Aplikacja rejestruje użycie i szacowany koszt według restauracji i miesiąca. Przed kolejnym zapytaniem sprawdza dostępny budżet, uwzględniając zapytania w toku. Brak klucza, przekroczenie limitu lub awaria API pozostawia ręczną klasyfikację dostępną.

## Kolejność wdrożenia

1. Logowanie przez HTTPS, bezpieczna sesja, ograniczenie prób logowania, wylogowanie i wybór restauracji. Backend sprawdza dostęp do restauracji przy każdym odczycie, zapisie, pobraniu pliku i eksporcie.
2. Import inwentur Excel i faktur z plików Excel lub XML KSeF, podgląd, kontrola powtórzeń i reguły zapamiętywane osobno dla każdej restauracji. W pierwszej wersji operator wgrywa pliki ręcznie.
3. Panel Food Cost z importem paczek, sprzedażą, inwenturami, historią cen, wykresami, filtrem dat i eksportem PDF.
4. Opcjonalne podpowiedzi AI w jednej wybranej restauracji. Ocena na podstawie liczby zaakceptowanych sugestii, czasu weryfikacji i kosztu na dokument.

## Dokumentacja techniczna

- [OpenAI — pierwsza integracja i rozliczenia API](https://developers.openai.com/api/docs/quickstart)
- [OpenAI — ochrona klucza API](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety)
- [OpenAI — przechowywanie danych API](https://developers.openai.com/api/docs/guides/your-data)
- [OWASP — logowanie](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) i [kontrola dostępu](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)
