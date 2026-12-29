"""Store the KSeF watermark and route downloaded invoices to the invoice queue."""

import hashlib
import logging
import uuid
from base64 import urlsafe_b64encode
from datetime import UTC, date, datetime, time, timedelta
from decimal import InvalidOperation
from xml.etree.ElementTree import ParseError

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .ksef_client import KsefClient, KsefError, records
from .models import AuditEvent, Invoice, KsefConnection, KsefInvoice, Restaurant
from .parser import Invalid, parse

SUBJECTS = ("Subject2", "Subject1")
INTERVAL = timedelta(minutes=30)
logger = logging.getLogger(__name__)


def token_cipher():
    # Keep KSeF credentials encrypted with a key derived from the application's server secret.
    key = hashlib.sha256(
        ("GastroBiznes360 KSeF token v1:" + settings.SECRET_KEY).encode()
    ).digest()
    return Fernet(urlsafe_b64encode(key))


def assign_invoice(entry, restaurant):
    """Call inside a transaction with the connection and destination locked."""
    if entry.assigned_at or entry.source is None:
        raise KsefError("Faktura została już przypisana.")
    if restaurant.nip != entry.connection.nip:
        raise KsefError("Restauracja musi mieć NIP użyty do pobrania faktury.")
    raw = bytes(entry.source)
    digest = hashlib.sha256(raw).hexdigest()
    match = Q(digest=digest) | Q(info__ksef=entry.number)
    try:
        info = parse(entry.number + ".xml", raw)
        match |= Q(identity=info["identity"])
    except (Invalid, InvalidOperation, ParseError):
        # Keep unsupported XMLs in the normal queue where the operator can see their errors.
        pass
    existing = (
        Invoice.objects.filter(match, restaurant=restaurant)
        .exclude(status__in=("error", "duplicate"))
        .order_by("id")
        .first()
    )
    entry.invoice = existing or Invoice.objects.create(
        restaurant=restaurant,
        name=entry.number + ".xml",
        source=raw,
        digest=digest,
        batch="ksef-" + uuid.uuid4().hex[:27],
        info={"ksef": entry.number, "fromKsef": True},
    )
    entry.assigned_at = timezone.now()
    entry.source = None
    entry.save(update_fields=("invoice", "assigned_at", "source"))
    return existing is None


def units_in(metadata):
    return [
        item["identifier"]["value"]
        for item in metadata.get("thirdSubjects") or []
        if (item.get("identifier") or {}).get("type") == "InternalId"
        and item["identifier"].get("value")
    ]


def save_invoice(connection, lease, metadata, raw):
    with transaction.atomic():
        owner = (
            KsefConnection.objects.select_for_update()
            .filter(pk=connection.pk, lease=lease)
            .first()
        )
        if owner is None:
            raise KsefError("Pobieranie przerwano. Uruchom je ponownie.")
        # The number is remembered after importing, including if the user later deletes the invoice.
        entry, created = KsefInvoice.objects.get_or_create(
            connection=owner,
            number=metadata["ksefNumber"],
            defaults={
                "reference": metadata.get("invoiceNumber", "")[:256],
                "issue_date": date.fromisoformat(metadata["issueDate"]),
                "seller": (metadata.get("seller", {}).get("name") or "")[:240],
                "source": raw,
                "units": units_in(metadata),
            },
        )
        if not created:
            return False
        restaurants = list(
            Restaurant.objects.select_for_update().filter(nip=owner.nip).order_by("pk")
        )
        if len(restaurants) == 1:
            return assign_invoice(entry, restaurants[0])
        eligible = [
            place
            for place in restaurants
            if place.ksef_unit and place.ksef_unit in entry.units
        ]
        if len(eligible) == 1:
            return assign_invoice(entry, eligible[0])
        return False


def claim():
    now = timezone.now()
    with transaction.atomic():
        connection = (
            KsefConnection.objects.select_for_update(skip_locked=True)
            .filter(next_run__lte=now)
            .exclude(encrypted_token="")
            .filter(Q(lease_until__isnull=True) | Q(lease_until__lte=now))
            .order_by("next_run", "pk")
            .first()
        )
        if connection:
            connection.lease = uuid.uuid4()
            connection.lease_until = now + timedelta(minutes=45)
            connection.save(update_fields=("lease", "lease_until"))
        return connection


def download(connection):
    if not Restaurant.objects.filter(nip=connection.nip).exists():
        raise KsefError("Brak restauracji z NIP-em zapisanym w tym połączeniu.")
    try:
        secret = token_cipher().decrypt(connection.encrypted_token.encode()).decode()
    except InvalidToken:
        raise KsefError(
            "Nie można odczytać zapisanego tokena. Wprowadź token ponownie."
        ) from None
    client = KsefClient()
    client.authenticate(connection.nip, secret)
    now = timezone.now()
    initial = datetime.combine(
        connection.start, time.min, timezone.get_default_timezone()
    ).astimezone(UTC)
    imported = 0
    more = False
    for subject in SUBJECTS:
        start = (
            datetime.fromisoformat(connection.cursors[subject])
            if subject in connection.cursors
            else initial
        )
        if start >= now:
            continue
        end = min(start + timedelta(days=60), now)
        package, key, iv = client.export(subject, start, end)
        for metadata, raw in records(package, key, iv):
            imported += save_invoice(connection, connection.lease, metadata, raw)
        if package["isTruncated"]:
            checkpoint = package.get("lastPermanentStorageDate")
        else:
            checkpoint = package.get("permanentStorageHwmDate")
        if not checkpoint:
            raise KsefError("KSeF nie podał daty, od której można wznowić pobieranie.")
        point = min(datetime.fromisoformat(checkpoint), end)
        if point <= start and package["isTruncated"]:
            raise KsefError("KSeF zwrócił uciętą paczkę bez nowego punktu kontynuacji.")
        if point > start:
            connection.cursors[subject] = point.isoformat()
            if not KsefConnection.objects.filter(
                pk=connection.pk, lease=connection.lease
            ).update(cursors=connection.cursors):
                raise KsefError("Pobieranie przerwano. Uruchom je ponownie.")
        more |= package["isTruncated"] or (end < now and point >= end)
    return imported, more


def process_ksef():
    connection = claim()
    if connection is None:
        return False
    update = {"lease": None, "lease_until": None}
    now = timezone.now()
    try:
        imported, more = download(connection)
        update.update(last_sync=timezone.now(), last_count=imported, error="")
        update["next_run"] = (
            timezone.now() + timedelta(minutes=10)
            if more
            else (timezone.now() + INTERVAL if connection.automatic else None)
        )
        if imported:
            AuditEvent.objects.create(
                actor="KSeF",
                action=AuditEvent.Action.UPLOAD,
                details={"nip": connection.nip, "importowane_faktury": imported},
            )
    except KsefError as exc:
        update.update(
            error=str(exc),
            next_run=timezone.now() + timedelta(seconds=exc.retry_after or 1800)
            if connection.automatic or exc.retry_after is not None
            else None,
        )
    except (
        Exception  # noqa: BLE001 - Keep the worker alive on malformed or unexpected API responses.
    ):  # Keep the optional integration separate from the regular invoice worker.
        # API messages, request URLs and tokens are intentionally not included in logs.
        logger.warning("Błąd synchronizacji KSeF dla połączenia %s", connection.pk)
        update.update(
            error="Nie udało się dokończyć importu KSeF. Spróbuj ponownie.",
            next_run=now + INTERVAL if connection.automatic else None,
        )
    KsefConnection.objects.filter(pk=connection.pk, lease=connection.lease).update(
        **update
    )
    return True
