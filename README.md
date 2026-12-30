# GastroBiznes360

Panel gastronomiczny z aplikacją Django i React, procesem importu i osobną bazą PostgreSQL 17. Docker Compose buduje frontend z kodu. PostgreSQL przechowuje konta, uprawnienia, dokumenty źródłowe, kategorie pozycji i dane okresów. Dane pozostają w wolumenie po restarcie i przebudowie aplikacji.

## Uruchomienie

Na tym Macu uruchom Docker Desktop i otwórz **Uruchom.command**. Aplikacja jest dostępna pod [adresem lokalnym](http://127.0.0.1:8765/). Okno terminala można zamknąć. Polecenie zatrzymania to `docker compose stop`.

Na nowym VPS z Docker Compose wykonaj w katalogu projektu poniższe polecenia. Plik .env tworzysz tylko przy pierwszej instalacji.

```sh
umask 077
test -f .env || (echo "POSTGRES_PASSWORD=$(openssl rand -hex 32)"; echo "DJANGO_SECRET_KEY=$(openssl rand -hex 48)") > .env
docker compose up -d --build
docker compose exec app python manage.py createsuperuser
```

Jako nazwę użytkownika i e-mail podaj ten sam adres. Dane administratora tworzy się raz dla danej bazy. W panelu **Moje konto** użytkownik zmienia własne hasło. Administrator może otworzyć panel administracyjny, tworzyć użytkowników i przypisywać ich do restauracji. Kopię danych wykonasz przez `docker compose exec -T db pg_dump -U gastro -Fc gastro > gastro.dump`.

Na VPS ustaw w .env `GASTRO_HOSTS=twoja.domena,127.0.0.1` i `GASTRO_HTTPS=1`. Skieruj reverse proxy z certyfikatem TLS na 127.0.0.1:8765, zachowując nagłówek Host i nadpisując X-Forwarded-Proto wartością https. Ponów `docker compose up -d`. Baza jest dostępna tylko wewnątrz sieci Compose.

## Praca z dokumentami

- Wybierz restaurację i dodaj do 250 dokumentów naraz. Obsługiwane są tekstowe PDF KSeF, XML KSeF w PLN, CSV, XLSX i ZIP. Limit to 15 MB na plik i 100 MB na paczkę. Przebieg importu aktualizuje się w otwartym panelu.
- W pliku XLSX każda zakładka może zawierać inną fakturę lub dalsze pozycje tej samej faktury. Tabela wymaga daty, numeru faktury, nazwy pozycji i kwoty netto. Nierozpoznane zakładki wymagają sprawdzenia. Rozbieżność sum blokuje zatwierdzenie.
- Faktury użyte w innej restauracji wymagają potwierdzenia. Kategorie pozycji i zapamiętane poprawki dotyczą wybranego lokalu. Usuwanie jest dostępne w szczegółach faktury.
- Dodaj inwenturę XLSX przez ten sam formularz co faktury. Po odczycie wybierz spis początkowy, śródokresowy lub końcowy dla bieżącego okresu. Suma żywności ze spisu początkowego i końcowego zasila food cost, a spisy śródokresowe są widoczne w danych okresu. Pozycje bez dostępnej wyceny są pomijane z ostrzeżeniem. Zbiorcze zakładki „total”, „razem” i „podsumowanie” są pomijane, gdy skoroszyt ma inne arkusze.
- Raport uwzględnia wybrany okres i restaurację. Przycisk PDF otwiera widok wydruku. W oknie drukowania wybierz zapis do PDF.

## Opcjonalna synchronizacja KSeF

W menu wybranej restauracji otwórz **Ustawienia restauracji → KSeF**. Zapisz token z uprawnieniem przeglądania faktur i datę początkową. Wybierz **Pobierz teraz** lub włącz automatyczne pobieranie. Przy wspólnym NIP-ie można wskazać IDWew każdego lokalu. Faktury bez jednoznacznego przypisania są dostępne do wyboru lokalu w sekcji KSeF.

Synchronizację wykonuje usługa `ksef` w Docker Compose. Środowiskiem domyślnym jest produkcja. Do prób z fikcyjnymi fakturami można uruchomić osobną instancję z własną bazą i `GASTRO_KSEF_ENV=test`. Zaszyfrowane tokeny są powiązane z kluczem `DJANGO_SECRET_KEY` danej instancji, więc zachowaj go przy przenoszeniu bazy.

Testy można uruchomić przez `docker compose exec -T app python manage.py test backend`.
