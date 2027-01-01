from functools import wraps
from urllib.parse import urlsplit

from django.conf import settings
from django.contrib.auth.forms import AuthenticationForm
from django.contrib.auth.views import LoginView
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.http import Http404, HttpResponseBadRequest
from django.urls import include, path, reverse
from django.views.decorators.cache import never_cache
from oauth2_provider.views import AuthorizationView, RevokeTokenView, TokenView
from oauth2_provider.views.metadata import OAuthServerMetadataView

from .audit import record
from .models import AuditEvent

REPORT_SCOPE = "reports:read"


def on_oauth_origin(view):
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        if (
            not settings.GASTRO_MCP_ORIGIN
            or request.build_absolute_uri("/").rstrip("/") != settings.GASTRO_MCP_ORIGIN
        ):
            raise Http404
        return view(request, *args, **kwargs)

    return wrapped


class ConnectorLoginForm(AuthenticationForm):
    def clean(self):
        if cache.get("failed", 0) >= 7:
            raise ValidationError("Odczekaj minutę przed kolejną próbą.")
        if self.cleaned_data.get("username"):
            self.cleaned_data["username"] = self.cleaned_data["username"].strip().lower()
        try:
            return super().clean()
        except ValidationError:
            cache.set("failed", cache.get("failed", 0) + 1, 60)
            raise


class ConnectorLogin(LoginView):
    template_name = "chatgpt/login.html"
    authentication_form = ConnectorLoginForm

    def get_redirect_url(self):
        target = super().get_redirect_url()
        if urlsplit(target).path == reverse("oauth2_provider:authorize"):
            return target
        return ""

    def get_default_redirect_url(self):
        return "/"

    def form_valid(self, form):
        response = super().form_valid(form)
        cache.delete("failed")
        record(form.get_user(), AuditEvent.Action.LOGIN)
        return response


class ConnectorAuthorization(AuthorizationView):
    login_url = "/oauth/login/"
    template_name = "chatgpt/authorize.html"

    def dispatch(self, request, *args, **kwargs):
        expected = settings.GASTRO_MCP_ORIGIN + "/mcp"
        params = request.POST if request.method == "POST" else request.GET
        if params.getlist("resource") != [expected]:
            return HttpResponseBadRequest("Nieprawidłowy adres integracji.")
        return super().dispatch(request, *args, **kwargs)


oauth_urls = [
    path("login/", on_oauth_origin(ConnectorLogin.as_view())),
    path("authorize/", on_oauth_origin(never_cache(ConnectorAuthorization.as_view())), name="authorize"),
    path("token/", on_oauth_origin(TokenView.as_view()), name="token"),
    path("revoke_token/", on_oauth_origin(RevokeTokenView.as_view()), name="revoke-token"),
]

urlpatterns = [
    path("oauth/", include((oauth_urls, "oauth2_provider"))),
    path(
        ".well-known/oauth-authorization-server",
        on_oauth_origin(OAuthServerMetadataView.as_view()),
    ),
]
