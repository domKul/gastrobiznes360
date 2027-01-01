import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

ROOT = Path(__file__).resolve().parent.parent
LOCAL = ROOT / ".local"
LOCAL.mkdir(mode=0o700, exist_ok=True)
secret = LOCAL / "secret"
if not os.getenv("DJANGO_SECRET_KEY") and not secret.exists():
    secret.write_text(secrets.token_urlsafe(55))
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY") or secret.read_text()
ALLOWED_HOSTS = os.getenv("GASTRO_HOSTS", "127.0.0.1,localhost").split(",")
INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "oauth2_provider",
    "backend",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
ROOT_URLCONF = "backend.urls"
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": LOCAL / "gastro.sqlite3",
        "OPTIONS": {"timeout": 20, "transaction_mode": "IMMEDIATE"},
    }
}
LANGUAGE_CODE = "pl"
TIME_ZONE = "Europe/Warsaw"
USE_TZ = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Strict"
SESSION_COOKIE_AGE = 30 * 24 * 60 * 60
SESSION_EXPIRE_AT_BROWSER_CLOSE = False
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = os.getenv("GASTRO_HTTPS") == "1"
DATA_UPLOAD_MAX_NUMBER_FILES = 250
FILE_UPLOAD_MAX_MEMORY_SIZE = 1024 * 1024
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

if os.getenv("PGHOST"):
    DATABASES["default"] = {
        "ENGINE": "django.db.backends.postgresql",
        "HOST": os.environ["PGHOST"],
        "NAME": os.environ["PGDATABASE"],
        "USER": os.environ["PGUSER"],
        "PASSWORD": os.environ["PGPASSWORD"],
    }
INSTALLED_APPS += [
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.admin",
]
MIDDLEWARE.append("django.contrib.messages.middleware.MessageMiddleware")
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]
STATIC_URL = "/assets/"
STATIC_ROOT = ROOT / "admin-assets"
AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 10},
    }
]

if os.getenv("GASTRO_HTTPS") == "1":
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

GASTRO_MCP_ORIGIN = os.getenv("GASTRO_MCP_ORIGIN", "").rstrip("/")
if GASTRO_MCP_ORIGIN:
    mcp_origin = urlsplit(GASTRO_MCP_ORIGIN)
    if (
        not mcp_origin.hostname
        or mcp_origin.username is not None
        or mcp_origin.path
        or mcp_origin.query
        or mcp_origin.fragment
        or (
            mcp_origin.scheme != "https"
            and not (
                mcp_origin.scheme == "http"
                and mcp_origin.hostname in {"localhost", "127.0.0.1", "::1"}
            )
        )
    ):
        raise ImproperlyConfigured("GASTRO_MCP_ORIGIN must be the HTTPS origin without a path.")

OAUTH2_PROVIDER = {
    "OIDC_ISS_ENDPOINT": GASTRO_MCP_ORIGIN + "/" if GASTRO_MCP_ORIGIN else "",
    "SCOPES": {
        "reports:read": "Odczyt podsumowań Food cost dla dostępnych restauracji",
        "offline_access": "Odnawianie dostępu do raportów bez ponownego logowania",
    },
    "DEFAULT_SCOPES": ["reports:read"],
    "REQUEST_APPROVAL_PROMPT": "force",
    "ACCESS_TOKEN_EXPIRE_SECONDS": 3600,
    "REFRESH_TOKEN_EXPIRE_SECONDS": 30 * 24 * 60 * 60,
    "REFRESH_TOKEN_REUSE_PROTECTION": True,
    "OAUTH2_GRANT_TYPES_SUPPORTED": ["authorization_code", "refresh_token"],
    "OAUTH2_RESPONSE_TYPES_SUPPORTED": ["code"],
    "COMPLIANT_BCP_RFC9700_PKCE_METHOD": True,
    "COMPLIANT_BCP_RFC9700_IMPLICIT_GRANT": True,
    "COMPLIANT_BCP_RFC9700_PASSWORD_GRANT": True,
    "COMPLIANT_BCP_RFC9700_AUTHZ_RESPONSE_ISS": True,
    "COMPLIANT_BCP_RFC9700_ACCESS_TOKEN_TRANSPORT": True,
    "COMPLIANT_BCP_RFC9700_TOKEN_STORAGE": True,
}
