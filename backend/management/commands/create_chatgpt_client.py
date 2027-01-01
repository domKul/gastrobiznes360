import re
from urllib.parse import urlsplit

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from oauth2_provider.models import get_application_model


class Command(BaseCommand):
    help = "Register a confidential OAuth client for the ChatGPT integration."

    def add_arguments(self, parser):
        parser.add_argument("redirect_uri", help="Exact OAuth redirect shown by ChatGPT")

    def handle(self, *args, **options):
        if not settings.GASTRO_MCP_ORIGIN:
            raise CommandError("Najpierw ustaw GASTRO_MCP_ORIGIN.")
        redirect_uri = options["redirect_uri"]
        uri = urlsplit(redirect_uri)
        if (
            uri.scheme != "https"
            or uri.netloc != "chatgpt.com"
            or uri.query
            or uri.fragment
            or not (
                uri.path == "/connector_platform_oauth_redirect"
                or re.fullmatch(r"/connector/oauth/[a-zA-Z0-9_-]+", uri.path)
            )
        ):
            raise CommandError("Podaj dokładny adres przekierowania OAuth z ChatGPT.")

        application = get_application_model()
        client = application(
            name="ChatGPT",
            client_type=application.CLIENT_CONFIDENTIAL,
            authorization_grant_type=application.GRANT_AUTHORIZATION_CODE,
            redirect_uris=redirect_uri,
        )
        secret = client.client_secret
        client.full_clean()
        client.save()
        self.stdout.write("Adres MCP: " + settings.GASTRO_MCP_ORIGIN + "/mcp")
        self.stdout.write("Client ID: " + client.client_id)
        self.stdout.write("Client secret (pokazywany tylko raz): " + secret)
