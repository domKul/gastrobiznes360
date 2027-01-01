# GastroBiznes360

GastroBiznes360 to aplikacja webowa do rozliczania zakupów i rzeczywistego food costu w jednej lub wielu restauracjach. Z jednego konta można przełączać lokale, importować paczki faktur, rozliczać okres z inwenturami i sprzedażą oraz prowadzić bibliotekę receptur.

![Strona główna GastroBiznes360 z nawigacją po restauracjach i podpisem użytkownika pod logo](docs/screenshots/strona-glowna.webp)

_Zrzuty przedstawiają działający interfejs z fikcyjnymi restauracjami, dokumentami i kontami._

## Jak działa aplikacja

| Obszar | Co można zrobić |
| --- | --- |
| **Restauracje** | Przełączać lokale w bocznym panelu. Każdy lokal ma własne dokumenty, reguły kategorii, zakresy raportów i udostępnione receptury. |
| **Faktury** | Importować paczki PDF i XML KSeF, XLSX, CSV oraz ZIP. Filtrować zakupy, sprzedaż, raporty POS, inwentury i statusy. Przeglądać ilości, ceny jednostkowe i kwoty netto produktów z każdej kategorii. |
| **Food cost** | Porównywać zakupy w czasie i według kategorii, rozliczać koszty spożywcze z inwenturami oraz obliczać procent w odniesieniu do sprzedaży spożywczej netto. |
| **Receptury** | Prowadzić wspólną bibliotekę dań i sosów ze zdjęciami, składnikami, gramaturą, liczbą porcji i instrukcjami. Używać jednej receptury sosu w kilku daniach i udostępniać receptury wybranym lokalom. |
| **Raporty** | Otwierać podsumowanie, raport szczegółowy lub rejestr dokumentów i zapisywać wydruk jako PDF. Raport pokazuje restaurację, okres i podpis osoby zalogowanej, która wygenerowała wydruk. |
| **Konto i administracja** | Edytować własne imię, nazwisko i hasło. Administrator systemu zarządza kontami, rolami i restauracjami oraz przegląda logi działań. |
| **KSeF** | Opcjonalnie pobierać faktury ręcznie albo cyklicznie dla wybranego NIP-u. Ustawienia są dostępne dla administratorów w nawigacji konkretnej restauracji. |

### Food cost i wykresy

Wybierz restaurację i zakres dat. Panel pokazuje zakupy netto, w tym spożywcze, sprzedaż spożywczą oraz koszty spożywcze. Wykresy odpowiadają na pytania, **kiedy rosły wydatki** i **które kategorie miały na to największy wpływ**. Szczegóły spisów są dostępne pod przyciskiem **Stany magazynu**.

![Panel Food cost z wynikiem procentowym, kosztami spożywczymi i dwoma wykresami zakupów](docs/screenshots/food-cost.webp)

Przy kompletnych danych koszty spożywcze to **stan początkowy + zakupy spożywcze netto − stan końcowy**. Food cost to te koszty podzielone przez sprzedaż spożywczą netto i pomnożone przez 100%. **Bar i napoje** są oddzielną kategorią i nie wchodzą do tego wskaźnika. Bez stanów na granicach okresu albo dodatniej sprzedaży panel nadal pokazuje zakupy i wskazuje brakujące dane. [Instrukcja rozliczenia okresu i importu](docs/food-cost.md).

### Od kategorii do konkretnego produktu

W **Food cost → Faktury** wybierz kategorię, aby otworzyć zestawienie pozycji z zakupów. Widać ilość w jednostce z dokumentu, średnią cenę jednostkową netto i łączną wartość. Rozwinięcie pozycji pokazuje faktury źródłowe. W **Do sprawdzenia** uzupełnisz m.in. brakujące kategorie, kierunek faktury lub potwierdzenie przypisania do restauracji.

![Rejestr faktur z filtrem Spożywcze i zestawieniem ilości, cen jednostkowych i wartości netto](docs/screenshots/faktury.webp)

### Dania, sosy i udostępnianie receptur

Nowe pozycje powstają w głównej zakładce **Receptury**, nad listą restauracji. W karcie dania można wskazać sos z biblioteki i podać ilość używaną w daniu. Przycisk **Udostępnij** przypisuje recepturę do wybranych lokali. Ich zakładki **Receptury** pokazują udostępnione pozycje.

![Karta gnocchi z liczbą porcji, gramaturą składników, odnośnikiem do sosu i sposobem przygotowania](docs/screenshots/receptury.webp)

## Technologie i architektura

| Warstwa | Rozwiązanie |
| --- | --- |
| Interfejs | Next.js 16, React 19 i TypeScript. Statyczny eksport, własny CSS, SVG w wykresach, ikony Lucide i lokalne fonty Fraunces oraz Manrope. |
| API i konta | Python 3.12, Django 5.2 i Gunicorn. Django obsługuje sesje, uprawnienia, panel administracyjny oraz serwuje zbudowany frontend. |
| Dane | PostgreSQL 17 i psycopg. Baza przechowuje m.in. konta, dokumenty źródłowe, wyniki odczytu, dane okresów i receptury. Docker trzyma dane w osobnym wolumenie. |
| Import | openpyxl do XLSX, pdfplumber do PDF z warstwą tekstową, parsery XML i CSV. Proces `worker` czyta kolejkę zapisaną w bazie. |
| KSeF | Oddzielny proces `ksef` pobiera faktury i przekazuje je do tej samej kolejki. Tokeny są szyfrowane po stronie serwera. |
| Wdrożenie | Docker Compose. Obecny VPS kieruje ruch HTTPS przez Caddy i kontener Nginx do aplikacji. Baza działa w sieci wewnętrznej Compose. |

Po wysłaniu paczki import wykonuje się w tle. Otwarty panel okresowo pobiera nowy stan i aktualizuje postęp oraz wyliczenia. Klasyfikacja wykorzystuje wbudowane reguły i poprawki zapamiętane dla lokalu. Do działania aplikacji nie potrzeba klucza OpenAI. [Konta, klasyfikacja i KSeF](docs/restauracje-i-ai.md).

## Uruchomienie lokalne

Wymagany jest Docker z Compose. Na macOS można też otworzyć [Uruchom.command](Uruchom.command) po uruchomieniu Docker Desktop.

```sh
umask 077
if [ ! -f .env ]; then
  {
    printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)"
    printf 'DJANGO_SECRET_KEY=%s\n' "$(openssl rand -hex 48)"
  } > .env
fi
docker compose up -d --wait --build
docker compose exec app python manage.py createsuperuser
```

Utwórz administratora przy pierwszym uruchomieniu bazy. Jako nazwę użytkownika i e-mail podaj ten sam adres. Otwórz [aplikację lokalną](http://127.0.0.1:8765/). Panel administracyjny jest w **Moje konto → Panel administratora**.

```sh
docker compose exec -T app python manage.py test backend
docker compose stop
```

## Wdrożenie i praca nad projektem

- **Nowy serwer z lokalnym portem aplikacji.** Bazowa konfiguracja wystawia aplikację na `127.0.0.1:8765`. Dodaj domenę do `GASTRO_HOSTS`, ustaw `GASTRO_HTTPS=1` i skieruj ruch przez reverse proxy z TLS. Proxy zachowuje nagłówek `Host` i przekazuje `X-Forwarded-Proto: https`.
- **Istniejący VPS.** Nakładka [deploy/vps.compose.yaml](deploy/vps.compose.yaml) usuwa lokalne wystawienie portu i dodaje Nginx w zewnętrznej sieci proxy. Używa `GASTRO_PROXY_NETWORK` i wspólnego pliku środowiska instancji. Wdrażaj wersję z aktualnego `main`, zachowując istniejący wolumen PostgreSQL.
- **Kopia zapasowa.** Polecenie `docker compose exec -T db pg_dump -U gastro -Fc gastro > gastro.dump` zapisuje bazę. Osobno zabezpiecz plik środowiska. Zachowanie `DJANGO_SECRET_KEY` jest potrzebne, aby po przeniesieniu instancji odczytać istniejące tokeny KSeF.
- **ChatGPT.** [Podłączenie wtyczki MCP](docs/chatgpt.md) opisuje włączenie odczytu raportów i połączenie konta.
- **Zmiany.** Nowe funkcje powstają na osobnych gałęziach. Po sprawdzeniu i akceptacji trafiają przez pull request do `main`, a zatwierdzona wersja jest wdrażana na VPS.
- **Kod.** [frontend/app](frontend/app) zawiera widoki i style, [backend](backend) API, import, modele i testy, a [deploy](deploy) konfigurację środowiska VPS. [Przewodnik po interfejsie](docs/frontend.md).

Poza obecnym zakresem pozostają pełny moduł audytu gastronomicznego, automatyczne rozliczanie strat i kosztów receptur, grafiki pracowników, karty menu oraz szkolenia i kontrola jakości produkcji.
