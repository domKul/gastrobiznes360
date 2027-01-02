import base64
import hashlib
from urllib.parse import parse_qs, urlencode, urlsplit

from django.conf import settings
from django.contrib.auth.models import User
from django.test import Client, TransactionTestCase, override_settings
from oauth2_provider.models import get_access_token_model, get_application_model
from starlette.testclient import TestClient

from .chatgpt_mcp import build_mcp
from .models import Invoice, Period, Restaurant

ORIGIN = "https://testserver"
RESOURCE = ORIGIN + "/mcp"
CALLBACK = "https://chatgpt.com/connector_platform_oauth_redirect"


@override_settings(
    GASTRO_MCP_ORIGIN=ORIGIN,
    OAUTH2_PROVIDER={**settings.OAUTH2_PROVIDER, "OIDC_ISS_ENDPOINT": ORIGIN + "/"},
)
class ChatGPTConnectorTests(TransactionTestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.user = User.objects.create_user("test-chatgpt", password="login-do-testu")
        self.restaurant = Restaurant.objects.create(name="Bistro użytkownika")
        self.restaurant.users.add(self.user)
        self.other = Restaurant.objects.create(name="Inna restauracja")
        application = get_application_model()
        self.application = application(
            name="ChatGPT",
            client_type=application.CLIENT_CONFIDENTIAL,
            authorization_grant_type=application.GRANT_AUTHORIZATION_CODE,
            redirect_uris=CALLBACK,
        )
        self.secret = self.application.client_secret
        self.application.save()
        self.start, self.end = "2026-11-16", "2026-11-30"
        Invoice.objects.create(
            restaurant=self.restaurant,
            status="ok",
            name="faktura.xml",
            source=b"source",
            info={
                "date": self.start,
                "direction": "purchase",
                "total": 1234,
                "lines": [{"category": "Żywność", "value": 1234}],
            },
        )
        Period.objects.create(
            restaurant=self.restaurant,
            start=self.start,
            end=self.end,
            values={"opening": 1000, "closing": 234, "sales": 5000},
        )
        self.verifier = "x" * 50
        challenge = base64.urlsafe_b64encode(
            hashlib.sha256(self.verifier.encode()).digest()
        ).decode().rstrip("=")
        self.authorization = {
            "response_type": "code",
            "client_id": self.application.client_id,
            "redirect_uri": CALLBACK,
            "scope": "reports:read offline_access",
            "state": "test-state",
            "resource": RESOURCE,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }

    def form(self, url, data):
        return self.client.post(
            url,
            {**data, "csrfmiddlewaretoken": self.client.cookies["csrftoken"].value},
            secure=True,
            HTTP_REFERER=ORIGIN + url,
        )

    def token(self, data):
        credentials = base64.b64encode(
            f"{self.application.client_id}:{self.secret}".encode()
        ).decode()
        return self.client.post(
            "/oauth/token/",
            urlencode(data),
            content_type="application/x-www-form-urlencoded",
            HTTP_AUTHORIZATION="Basic " + credentials,
            secure=True,
        )

    def test_oauth_discovery_login_consent_and_mcp(self):
        metadata = self.client.get("/.well-known/oauth-authorization-server", secure=True)
        self.assertEqual(metadata.status_code, 200)
        self.assertEqual(metadata.json()["issuer"], ORIGIN + "/")
        self.assertEqual(metadata.json()["token_endpoint"], ORIGIN + "/oauth/token/")
        self.assertIn("S256", metadata.json()["code_challenge_methods_supported"])
        self.assertNotIn("registration_endpoint", metadata.json())

        flow = self.client.get("/oauth/authorize/", self.authorization, secure=True)
        self.assertEqual(flow.status_code, 302)
        next_path = parse_qs(urlsplit(flow["Location"]).query)["next"][0]
        login_page = self.client.get(flow["Location"], secure=True)
        self.assertContains(login_page, "Połącz konto")
        self.assertContains(login_page, '<meta name="referrer" content="same-origin">')
        signed_in = self.form(
            "/oauth/login/",
            {"username": "TEST-CHATGPT", "password": "login-do-testu", "next": next_path},
        )
        self.assertRedirects(signed_in, next_path, fetch_redirect_response=False)
        consent = self.client.get(next_path, secure=True)
        self.assertContains(consent, "Zezwól na odczyt")
        self.assertContains(consent, 'name="resource"')
        denied = self.form("/oauth/authorize/", self.authorization)
        self.assertEqual(parse_qs(urlsplit(denied["Location"]).query)["error"], ["access_denied"])
        approved = self.form("/oauth/authorize/", {**self.authorization, "allow": "true"})
        callback = parse_qs(urlsplit(approved["Location"]).query)
        self.assertEqual(callback["state"], ["test-state"])
        self.assertEqual(callback["iss"], [ORIGIN + "/"])
        exchange = {
            "grant_type": "authorization_code",
            "code": callback["code"][0],
            "redirect_uri": CALLBACK,
            "resource": RESOURCE,
        }
        self.assertEqual(self.token({**exchange, "code_verifier": "z" * 50}).status_code, 400)
        tokens = self.token({**exchange, "code_verifier": self.verifier})
        self.assertEqual(tokens.status_code, 200, tokens.json().get("error"))
        raw_token = tokens.json()["access_token"]
        refresh_token = tokens.json()["refresh_token"]

        with TestClient(build_mcp(ORIGIN), base_url=ORIGIN) as http:
            protected = http.get("/.well-known/oauth-protected-resource/mcp").json()
            self.assertEqual(protected["resource"], RESOURCE)
            self.assertEqual(protected["authorization_servers"], [ORIGIN + "/"])
            headers = {"Accept": "application/json, text/event-stream"}

            def rpc(method, params=None, bearer=None):
                request = {"jsonrpc": "2.0", "id": 1, "method": method}
                if params is not None:
                    request["params"] = params
                auth = {"Authorization": f"Bearer {bearer}"} if bearer else {}
                return http.post("/mcp", headers={**headers, **auth}, json=request)

            unauthorized = rpc("tools/list")
            self.assertEqual(unauthorized.status_code, 401)
            self.assertIn("oauth-protected-resource/mcp", unauthorized.headers["www-authenticate"])
            tools = rpc("tools/list", bearer=raw_token).json()["result"]["tools"]
            self.assertEqual({tool["name"] for tool in tools}, {"list_restaurants", "get_food_cost"})

            def tool(name, arguments=None, bearer=raw_token):
                return rpc("tools/call", {"name": name, "arguments": arguments or {}}, bearer)

            result = tool("list_restaurants").json()["result"]["structuredContent"]
            self.assertEqual(result["restaurants"], [{"id": self.restaurant.pk, "name": self.restaurant.name}])
            arguments = {"restaurant_id": self.restaurant.pk, "start_date": self.start, "end_date": self.end}
            result = tool("get_food_cost", arguments).json()["result"]["structuredContent"]
            self.assertEqual((result["used"], result["ratio"]), (2000, 40))
            blocked = tool("get_food_cost", {**arguments, "restaurant_id": self.other.pk}).json()
            self.assertIn("error", blocked["result"]["structuredContent"])
            self.restaurant.users.remove(self.user)
            denied = tool("get_food_cost", arguments).json()["result"]["structuredContent"]
            self.assertIn("error", denied)

            refreshed = self.token({"grant_type": "refresh_token", "refresh_token": refresh_token})
            self.assertEqual(refreshed.status_code, 200)
            refreshed_token = refreshed.json()["access_token"]
            self.assertEqual(tool("list_restaurants", bearer=refreshed_token).status_code, 200)
            token_model = get_access_token_model()
            token_model.objects.filter(user=self.user).update(resource=["https://other.invalid/mcp"])
            self.assertEqual(tool("list_restaurants", bearer=refreshed_token).status_code, 401)
