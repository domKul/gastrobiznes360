# GastroBiznes360 w ChatGPT

Wtyczka udostępnia dwa narzędzia do odczytu. `list_restaurants` pokazuje restauracje dostępne dla połączonego konta. `get_food_cost` pobiera raport jednej restauracji za zakres dat. Obliczenia pochodzą z tego samego kodu co panel Food cost. Niedostępny wskaźnik ma wartość `null` i opis przyczyny. Kwoty w odpowiedzi MCP są w groszach, a wskaźnik `ratio` w procentach.

## Konfiguracja wdrożenia

1. Ustaw `GASTRO_MCP_ORIGIN` w środowisku kontenera `app` na publiczny adres HTTPS instancji, bez ścieżki, np. `https://gastro.example.com`. Ten host musi znajdować się w `GASTRO_HOSTS`. Skonfiguruj również `GASTRO_HTTPS=1` i prawidłowe przekazywanie protokołu HTTPS przez proxy. Pusta wartość `GASTRO_MCP_ORIGIN` wyłącza integrację.
2. Przekieruj do aplikacji `/mcp`, `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-authorization-server` oraz `/oauth/login/`, `/oauth/authorize/`, `/oauth/token/` i `/oauth/revoke_token/`. Jeśli proxy wymaga osobnego hasła HTTP Basic, wyłącz je wyłącznie dla tych ścieżek. MCP wymaga tokenu OAuth, a logowanie do OAuth dalej korzysta z hasła konta GastroBiznes360. Na tych ścieżkach proxy przekazuje nagłówek `Authorization` do aplikacji. Zastosuj aktualną konfigurację Nginx z limitem prób logowania.
3. Uruchom migracje przez Compose. Utwórz klienta OAuth z dokładnym adresem powrotu podanym przez ChatGPT. Dla integracji z obsługą identyfikacji wystawcy standardowy adres to `https://chatgpt.com/connector_platform_oauth_redirect`. Polecenie pokaże sekret klienta tylko raz. Uruchom je w prywatnym terminalu.

   ```sh
   docker compose exec app python manage.py create_chatgpt_client 'https://chatgpt.com/connector_platform_oauth_redirect'
   ```

## Podłączenie i test

1. Otwórz **Wtyczki → + → Dodaj niestandardowy MCP** w ChatGPT. Nazwij wtyczkę **GastroBiznes360**, wpisz adres `https://gastro.example.com/mcp`, wybierz **OAuth** i podaj identyfikator oraz sekret klienta z konfiguracji.
2. Połącz konto przez ekran logowania GastroBiznes360 i wybierz **Zezwól na odczyt**. Hasło użytkownika wpisuje się na stronie GastroBiznes360.
3. W rozmowie wybierz `@GastroBiznes360` i zapytaj „Jakie były zakupy spożywcze w restauracji Adriano od 16 do 30 listopada 2026?”. Porównaj odpowiedź z tym samym zakresem w panelu. Jeśli nazwa albo rok są niejednoznaczne, podaj je wprost.

Możesz odłączyć konto w ustawieniach wtyczki ChatGPT. Integracja udostępnia również standardowy punkt odwoływania tokenów OAuth. Przy zmianie przypisania restauracji dostęp zmienia się przy następnym zapytaniu.

[Konfiguracja niestandardowego MCP w ChatGPT](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [Uwierzytelnianie wtyczek](https://developers.openai.com/plugins/build/auth)
