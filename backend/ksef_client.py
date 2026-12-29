"""Client for the read-only KSeF 2.0 invoice export API."""

import base64
import binascii
import hashlib
import json
import os
import re
from datetime import datetime
from tempfile import SpooledTemporaryFile
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from zipfile import BadZipFile, ZipFile

from cryptography import x509
from cryptography.hazmat.primitives import hashes, padding
from cryptography.hazmat.primitives.asymmetric import padding as rsa_padding
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from django.utils import timezone

BASE_URLS = {
    "production": "https://api.ksef.mf.gov.pl/v2",
    "test": "https://api-test.ksef.mf.gov.pl/v2",
}
MIB = 1024**2
KSEF_NUMBER = re.compile(r"[A-Za-z0-9-]{10,64}")


class KsefError(Exception):
    def __init__(self, message, retry_after=None):
        super().__init__(message)
        self.retry_after = retry_after


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def b64(value):
    return base64.b64encode(value).decode("ascii")


def request(url, *, payload=None, token=None, limit=4 * MIB):
    headers = {
        "Accept": "application/json" if limit == 4 * MIB else "application/octet-stream"
    }
    if payload is not None:
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = "Bearer " + token
    data = json.dumps(payload).encode() if payload is not None else None
    try:
        with build_opener(NoRedirect()).open(
            Request(url, data=data, headers=headers), timeout=30
        ) as response:
            result = response.read(limit + 1)
    except HTTPError as exc:
        if exc.code == 429:
            retry = exc.headers.get("Retry-After", "")
            seconds = int(retry) if retry.isdecimal() and len(retry) < 8 else 1800
            raise KsefError(
                "KSeF ograniczył liczbę wywołań. Pobieranie zostanie ponowione.",
                max(60, seconds),
            ) from None
        if exc.code in (401, 403):
            raise KsefError(
                "Sprawdź token, jego ważność i uprawnienie do odczytu faktur."
            ) from None
        raise KsefError(f"KSeF zwrócił błąd HTTP {exc.code}.") from None
    except (TimeoutError, URLError, OSError):
        raise KsefError(
            "Nie udało się połączyć z KSeF. Spróbuj ponownie później."
        ) from None
    if len(result) > limit:
        raise KsefError("Część odpowiedzi KSeF przekracza obsługiwany rozmiar.")
    return result


def unseal_part(content, part, key, iv):
    if (
        len(content) != part["encryptedPartSize"]
        or b64(hashlib.sha256(content).digest()) != part["encryptedPartHash"]
    ):
        raise KsefError(
            "Nie zgadza się rozmiar lub suma kontrolna zaszyfrowanej paczki KSeF."
        )
    decrypt = Cipher(algorithms.AES(key), modes.CBC(iv)).decryptor()
    unpad = padding.PKCS7(128).unpadder()
    result = (
        unpad.update(decrypt.update(content) + decrypt.finalize()) + unpad.finalize()
    )
    if (
        len(result) != part["partSize"]
        or b64(hashlib.sha256(result).digest()) != part["partHash"]
    ):
        raise KsefError("Nie zgadza się suma kontrolna części paczki KSeF.")
    return result


class KsefClient:
    def __init__(self):
        environment = os.getenv("GASTRO_KSEF_ENV", "production")
        if environment not in BASE_URLS:
            raise KsefError("Nieprawidłowo skonfigurowano środowisko KSeF.")
        self.base = BASE_URLS[environment]
        self.token = None
        self.certificates = None

    def json(self, path, *, payload=None, token=None):
        return json.loads(request(self.base + path, payload=payload, token=token))

    def seal(self, value, usage):
        if self.certificates is None:
            self.certificates = self.json("/security/public-key-certificates")
        now = timezone.now()
        active = [
            cert
            for cert in self.certificates
            if usage in cert["usage"]
            and datetime.fromisoformat(cert["validFrom"])
            <= now
            < datetime.fromisoformat(cert["validTo"])
        ]
        for certificate in sorted(
            active,
            key=lambda cert: datetime.fromisoformat(cert["validFrom"]),
            reverse=True,
        ):
            key = x509.load_der_x509_certificate(
                base64.b64decode(certificate["certificate"])
            ).public_key()
            if isinstance(key, RSAPublicKey):
                digest = hashes.SHA256()
                encrypted = key.encrypt(
                    value,
                    rsa_padding.OAEP(
                        mgf=rsa_padding.MGF1(digest), algorithm=digest, label=None
                    ),
                )
                return b64(encrypted), certificate.get("publicKeyId")
        raise KsefError("KSeF nie udostępnił aktywnego klucza RSA do tego żądania.")

    def wait(self, path, token, *, attempts, delay, failure):
        for _ in range(attempts):
            response = self.json(path, token=token)
            code = response["status"]["code"]
            if code == 200:
                return response
            if code >= 300:
                raise KsefError(f"{failure} Kod KSeF {code}.")
            sleep(delay)
        raise KsefError(
            "KSeF nadal przetwarza zapytanie. Pobieranie zostanie ponowione.", 300
        )

    def authenticate(self, nip, secret):
        challenge = self.json("/auth/challenge", payload={})
        encrypted, public_key = self.seal(
            f"{secret}|{challenge['timestampMs']}".encode(), "KsefTokenEncryption"
        )
        payload = {
            "challenge": challenge["challenge"],
            "contextIdentifier": {"type": "Nip", "value": nip},
            "encryptedToken": encrypted,
        }
        if public_key:
            payload["publicKeyId"] = public_key
        init = self.json("/auth/ksef-token", payload=payload)
        token = init["authenticationToken"]["token"]
        reference = quote(init["referenceNumber"], safe="")
        self.wait(
            "/auth/" + reference,
            token,
            attempts=14,
            delay=1,
            failure="KSeF odrzucił uwierzytelnienie.",
        )
        tokens = self.json("/auth/token/redeem", token=token, payload={})
        self.token = tokens["accessToken"]["token"]

    def export(self, subject, start, end):
        key, iv = os.urandom(32), os.urandom(16)
        encrypted, public_key = self.seal(key, "SymmetricKeyEncryption")
        encryption = {
            "encryptedSymmetricKey": encrypted,
            "initializationVector": b64(iv),
        }
        if public_key:
            encryption["publicKeyId"] = public_key
        export = self.json(
            "/invoices/exports",
            token=self.token,
            payload={
                "encryption": encryption,
                "compressionType": "Zip",
                "filters": {
                    "subjectType": subject,
                    "dateRange": {
                        "dateType": "PermanentStorage",
                        "from": start.isoformat(),
                        "to": end.isoformat(),
                        "restrictToPermanentStorageHwmDate": True,
                    },
                },
            },
        )
        path = "/invoices/exports/" + quote(export["referenceNumber"], safe="")
        package = self.wait(
            path,
            self.token,
            attempts=30,
            delay=2,
            failure="KSeF odrzucił eksport faktur.",
        )["package"]
        return package, key, iv


def records(package, key, iv):
    parts = sorted(package["parts"], key=lambda part: part["ordinalNumber"])
    if package["invoiceCount"] == 0:
        return
    if package.get("compressionType", "Zip") != "Zip" or not parts:
        raise KsefError("KSeF nie zwrócił kompletnej paczki ZIP.")
    with SpooledTemporaryFile(max_size=4 * MIB) as buffer:
        for index, part in enumerate(parts, 1):
            url = urlsplit(part["url"])
            if (
                index != part["ordinalNumber"]
                or part["method"] != "GET"
                or url.scheme != "https"
                or not url.hostname
                or url.username
                or url.password
            ):
                raise KsefError(
                    "KSeF zwrócił nieprawidłowy adres lub kolejność części paczki."
                )
            # Signed package URLs are supplied by the official API. They never receive the bearer token.
            encrypted = request(part["url"], limit=51 * MIB)
            buffer.write(unseal_part(encrypted, part, key, iv))
        buffer.seek(0)
        try:
            with ZipFile(buffer) as archive:
                manifest = archive.getinfo("_metadata.json")
                if manifest.file_size > 32 * MIB:
                    raise KsefError("Metadane paczki KSeF są za duże.")
                meta = json.loads(archive.read(manifest))
                invoices = meta["invoices"] if isinstance(meta, dict) else meta
                unique = {item["ksefNumber"] for item in invoices}
                if len(invoices) != package["invoiceCount"] or len(unique) != len(
                    invoices
                ):
                    raise KsefError(
                        "Liczba faktur w paczce KSeF nie zgadza się z metadanymi."
                    )
                for item in invoices:
                    number = item["ksefNumber"]
                    if not KSEF_NUMBER.fullmatch(number):
                        raise KsefError("Paczka zawiera nieprawidłowy numer KSeF.")
                    file = archive.getinfo(number + ".xml")
                    if file.file_size > 30 * MIB:
                        raise KsefError(
                            "Faktura XML przekracza maksymalny rozmiar 30 MB."
                        )
                    yield item, archive.read(file)
        except (BadZipFile, KeyError, ValueError, binascii.Error):
            raise KsefError("Nie udało się odczytać kompletnej paczki KSeF.") from None
