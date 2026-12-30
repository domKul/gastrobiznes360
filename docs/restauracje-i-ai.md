# Restauracje, konta, klasyfikacja i KSeF

[Powrót do README](../README.md)

## Konta i dostęp

Jedno konto może obsługiwać kilka restauracji. Import, dokumenty, raporty i zapamiętane klasyfikacje są przypisane do lokalu. Serwer sprawdza dostęp do restauracji również przy bezpośrednim wywołaniu API.

| Rola | Dostęp |
| --- | --- |
| **Administrator systemu** | Wszystkie restauracje, import i raporty, konfiguracja KSeF oraz panel zarządzania kontami, rolami, lokalami i logami. Może usuwać restauracje w panelu administracyjnym. |
| **Administrator** | Przypisane lokale, ich operacje i ustawienia KSeF oraz możliwość dodawania restauracji. |
| **Właściciel** | Przypisane lokale oraz praca z dokumentami, raportami i dostępnymi recepturami. Ustawienia restauracji i operacje KSeF są zastrzeżone dla administratorów. |

Nowe konta i przypisania obsługuje administrator systemu w **Moje konto → Panel administratora**. Logi obejmują m.in. dodanie paczki, trwałe usunięcie dokumentów, zatwierdzenie faktury i zmiany w panelu administracyjnym.

Logowanie używa adresu e-mail i hasła. Django przechowuje skróty haseł. Sesja ma ważność 30 dni od logowania. **Zapamiętaj login** zapisuje w przeglądarce adres wpisany w formularzu. **Moje konto** pozwala zmienić imię, nazwisko i hasło, a sam login służy tam do wglądu.

## Klasyfikacja pozycji

1. Import rozpoznaje typ dokumentu, odczytuje pozycje i próbuje ustalić kierunek faktury na podstawie NIP-u restauracji.
2. Dopasowanie korzysta z reguł wbudowanych w aplikację. Przykładowo **mleko** trafia do **Spożywcze**, a **mleczko CIF** do **Chemia**.
3. Poprawka zapamiętana w danej restauracji ma pierwszeństwo przy ponownym dopasowaniu dostawcy i nazwy pozycji. Reguły zakupów i sprzedaży są rozdzielone.
4. Nieznana pozycja, duplikat o niezgodnej wartości lub niejednoznaczne przypisanie przechodzą odpowiednią ścieżkę weryfikacji. W **Do sprawdzenia** można zobaczyć powód i dostępne działania.

**Aplikacja nie używa dziś generatywnego AI do klasyfikacji.** Rozpoznawanie formatów i kategorii działa na parserach, regułach i zapisanych poprawkach. Ewentualne podpowiedzi dla nieznanych nazw to temat do dalszego rozwoju. W obecnym interfejsie import odbywa się z plików lub KSeF. Przycisk robienia zdjęć faktur telefonem jest wycofany.

## Opcjonalna synchronizacja KSeF

1. W menu wybranego lokalu otwórz zębatkę **Ustawienia restauracji**, a następnie rozwiń **KSeF**.
2. Podaj token KSeF z uprawnieniem przeglądania faktur dla NIP-u restauracji i ustaw datę początkową.
3. Wybierz **Pobierz teraz** lub włącz automatyczne pobieranie. Proces w tle sprawdza kolejne dokumenty w cyklach, zwykle co 30 minut po zakończeniu poprzedniego przebiegu.
4. Przy wspólnym NIP-ie przypisz **IDWew**, jeśli identyfikuje właściwy lokal. Faktury bez jednoznacznego przypisania czekają w KSeF do ręcznego wyboru restauracji. Operator zarządzający połączeniem musi mieć dostęp do wszystkich lokali przypisanych do tego NIP-u.
5. Przypisane faktury trafiają do kolejki dokumentów danego lokalu. Ich dalsze rozliczenie i weryfikacja przebiegają jak przy imporcie z plików.

Domyślnie działa środowisko produkcyjne. Do prób użyj osobnej instancji z własną bazą i `GASTRO_KSEF_ENV=test`. Zaszyfrowane tokeny są związane z `DJANGO_SECRET_KEY` instancji, dlatego przy przenoszeniu bazy zachowaj również ten klucz.
