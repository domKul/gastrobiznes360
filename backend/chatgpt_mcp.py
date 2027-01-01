from hashlib import sha256
from urllib.parse import urlsplit

from asgiref.sync import sync_to_async
from django.contrib.auth.models import User
from django.db import close_old_connections
from mcp import types
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.provider import AccessToken
from mcp.server.auth.settings import AuthSettings
from mcp.server.mcpserver import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from oauth2_provider.models import get_access_token_model
from pydantic import AnyHttpUrl

from .chatgpt_oauth import REPORT_SCOPE
from .reporting import food_cost_data, read_range
from .roles import accessible_restaurants


def within_database(call, *args):
    close_old_connections()
    try:
        return call(*args)
    finally:
        close_old_connections()


database_call = sync_to_async(within_database, thread_sensitive=True)


class ReportTokenVerifier:
    def __init__(self, resource):
        self.resource = resource

    async def verify_token(self, token: str) -> AccessToken | None:
        return await database_call(self.load_token, token)

    def load_token(self, token):
        credential = (
            get_access_token_model()
            .objects.select_related("application")
            .filter(
                token_checksum=sha256(token.encode()).hexdigest(),
                user__is_active=True,
                application__isnull=False,
            )
            .first()
        )
        if (
            credential is None
            or not credential.is_valid()
            or credential.resource != [self.resource]
        ):
            return None
        return AccessToken(
            token=token,
            client_id=credential.application.client_id,
            scopes=credential.scope.split(),
            expires_at=int(credential.expires.timestamp()),
            resource=self.resource,
            subject=str(credential.user_id),
        )


def restaurants_for_user(subject):
    user = User.objects.filter(pk=subject, is_active=True).first()
    return accessible_restaurants(user) if user else None


def list_restaurant_data(subject):
    places = restaurants_for_user(subject)
    if places is None:
        return {"error": "Dostęp do konta wygasł."}
    return {"restaurants": list(places.order_by("name", "id").values("id", "name"))}


def report_for_restaurant(subject, restaurant_id, start_date, end_date):
    try:
        start, end = read_range({"start": start_date, "end": end_date})
    except ValueError:
        return {"error": "Podaj prawidłowy zakres dat w formacie RRRR-MM-DD."}
    if not 0 < restaurant_id < 2**63:
        return {"error": "Wybierz restaurację z listy dostępnych restauracji."}
    places = restaurants_for_user(subject)
    place = places.filter(pk=restaurant_id).first() if places is not None else None
    if place is None:
        return {"error": "Restauracja jest niedostępna na tym koncie."}
    return food_cost_data(place.invoice_set.all(), place, start, end)


def build_mcp(origin):
    resource = origin + "/mcp"
    auth = AuthSettings(
        issuer_url=AnyHttpUrl(origin),
        resource_server_url=AnyHttpUrl(resource),
        required_scopes=[REPORT_SCOPE],
        validate_token_resource=True,
    )
    server = MCPServer(
        "GastroBiznes360",
        instructions=(
            "Ustal ID lokalu przez list_restaurants. Przy niejednoznacznej nazwie "
            "lub datach poproś o doprecyzowanie. Kwoty zwracane są w groszach, "
            "a wskaźnik ratio w procentach. Podaj zakres oraz powód, gdy wskaźnik "
            "jest niedostępny. Jeśli wynik jest częściowy, powiedz o tym."
        ),
        auth=auth,
        token_verifier=ReportTokenVerifier(resource),
    )
    annotations = types.ToolAnnotations(
        readOnlyHint=True,
        destructiveHint=False,
        idempotentHint=True,
        openWorldHint=False,
    )
    metadata = {"securitySchemes": [{"type": "oauth2", "scopes": [REPORT_SCOPE]}]}

    @server.tool(annotations=annotations, meta=metadata, structured_output=True)
    async def list_restaurants() -> dict:
        """Pobierz nazwy i identyfikatory restauracji dostępnych na połączonym koncie."""
        return await database_call(list_restaurant_data, get_access_token().subject)

    @server.tool(annotations=annotations, meta=metadata, structured_output=True)
    async def get_food_cost(restaurant_id: int, start_date: str, end_date: str) -> dict:
        """Pobierz rzeczywisty food cost, zakupy i sprzedaż. Użyj ID z listy restauracji i dat RRRR-MM-DD."""
        return await database_call(
            report_for_restaurant,
            get_access_token().subject,
            restaurant_id,
            start_date,
            end_date,
        )

    return server.streamable_http_app(
        stateless_http=True,
        json_response=True,
        max_request_body_size=128 * 1024,
        transport_security=TransportSecuritySettings(
            enable_dns_rebinding_protection=True,
            allowed_hosts=[urlsplit(origin).netloc],
            allowed_origins=[origin, "https://chatgpt.com"],
        ),
    )
