import re
from datetime import date

from django.db import transaction
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone

from .ksef_client import KsefError
from .ksef_sync import assign_invoice, token_cipher
from .models import AuditEvent, KsefConnection, KsefInvoice, Restaurant
from .roles import role_of


def error(message, status=400):
    return JsonResponse({"error": message}, status=status)


def state(connection, restaurants, place, manage):
    return {
        "nip": place.nip,
        "unit": place.ksef_unit,
        "canManage": manage,
        "connected": bool(connection and connection.encrypted_token),
        "automatic": bool(connection and connection.automatic),
        "start": connection.start
        if connection
        else timezone.localdate().replace(day=1),
        "status": (
            "running"
            if connection.lease_until and connection.lease_until > timezone.now()
            else "queued"
            if connection.next_run and connection.next_run <= timezone.now()
            else "idle"
        )
        if connection
        else "idle",
        "lastSync": connection.last_sync if connection else None,
        "lastCount": connection.last_count if connection else 0,
        "error": connection.error if connection else "",
        "restaurants": list(restaurants.order_by("pk").values("id", "name"))
        if manage
        else [],
        "pending": list(
            KsefInvoice.objects.filter(connection=connection, assigned_at__isnull=True)
            .order_by("-issue_date", "-pk")
            .values("id", "number", "reference", "issue_date", "seller")[:100]
        )
        if manage and connection
        else [],
    }


def ksef_api(request):
    if not request.user.is_authenticated:
        return error("Zaloguj się ponownie.", 401)
    if role_of(request.user) not in {"system", "administrator"}:
        return error("Ustawienia KSeF są dostępne dla administratorów.", 403)
    if request.method not in ("GET", "POST"):
        return error("Niedozwolona metoda.", 405)
    data = request.GET if request.method == "GET" else request.POST
    place_id = data.get("place", "")
    if not place_id.isdecimal() or len(place_id) > 18:
        return error("Wybierz restaurację.")
    places = Restaurant.objects.all()
    if not request.user.is_superuser:
        places = places.filter(users=request.user)
    place = get_object_or_404(places, pk=place_id)
    valid = bool(re.fullmatch(r"[0-9]{10}", place.nip))
    restaurants = (
        Restaurant.objects.filter(nip=place.nip) if valid else Restaurant.objects.none()
    )
    manage = valid and not restaurants.exclude(pk__in=places.values("pk")).exists()
    if request.method == "GET":
        connection = (
            KsefConnection.objects.filter(nip=place.nip)
            .defer("encrypted_token")
            .first()
            if manage
            else None
        )
        response = JsonResponse(state(connection, restaurants, place, manage))
        response["Cache-Control"] = "private, no-store"
        return response
    if not manage:
        return error(
            "Uzupełnij NIP lub skontaktuj się z administratorem wszystkich lokali tego NIP-u.",
            403,
        )
    action = data.get("action")
    now = timezone.now()
    with transaction.atomic():
        connection = (
            KsefConnection.objects.select_for_update().filter(nip=place.nip).first()
        )
        if connection and connection.lease_until and connection.lease_until > now:
            return error("Trwa pobieranie faktur. Poczekaj na jego zakończenie.", 409)
        # Recheck shared-NIP access before changing settings or moving a document.
        locations = list(restaurants.select_for_update().order_by("pk"))
        if place.pk not in {location.pk for location in locations} or places.filter(
            nip=place.nip
        ).count() != len(locations):
            return error(
                "Zmieniły się restauracje przypisane do NIP-u. Odśwież widok.", 409
            )
        if action == "save":
            token = data.get("token", "").strip()
            unit = data.get("unit", "").strip()
            try:
                start = date.fromisoformat(data.get("start", ""))
            except ValueError:
                return error("Podaj prawidłową datę początkową.")
            if start > timezone.localdate():
                return error("Data początkowa nie może być w przyszłości.")
            if unit and not re.fullmatch(rf"{place.nip}-[0-9]{{5}}", unit):
                return error("Podaj IDWew w formacie NIP-12345.")
            if unit and any(
                location.pk != place.pk and location.ksef_unit == unit
                for location in locations
            ):
                return error("Ten IDWew jest już przypisany do innej restauracji.")
            if token and (
                len(token) > 160
                or not token.isascii()
                or any(char.isspace() for char in token)
            ):
                return error("Wklej prawidłowy token KSeF.")
            if not token and (connection is None or not connection.encrypted_token):
                return error("Wklej token KSeF z uprawnieniem przeglądania faktur.")
            if connection is None:
                connection = KsefConnection(nip=place.nip, start=start)
            if token:
                connection.encrypted_token = (
                    token_cipher().encrypt(token.encode()).decode()
                )
            if connection.start != start:
                connection.start = start
                connection.cursors = {}
            connection.automatic = data.get("automatic") == "true"
            connection.next_run = now if connection.automatic else None
            connection.error = ""
            connection.save()
            Restaurant.objects.filter(pk=place.pk).update(ksef_unit=unit)
            AuditEvent.objects.create(
                actor=request.user.get_username(),
                restaurant=place.name,
                action=AuditEvent.Action.ADMIN,
                details={"operacja": "Zapisano ustawienia KSeF"},
            )
        elif action == "assign" and connection:
            entry_id = data.get("id", "")
            if not entry_id.isdecimal() or len(entry_id) > 18:
                return error("Wybierz fakturę do przypisania.")
            entry = get_object_or_404(
                KsefInvoice.objects.select_for_update(),
                pk=entry_id,
                connection=connection,
            )
            try:
                assign_invoice(entry, place)
            except KsefError as exc:
                return error(str(exc))
            AuditEvent.objects.create(
                actor=request.user.get_username(),
                restaurant=place.name,
                action=AuditEvent.Action.UPLOAD,
                details={"źródło": "KSeF", "numer_ksef": entry.number},
            )
        elif action == "sync" and connection and connection.encrypted_token:
            connection.next_run = now
            connection.error = ""
            connection.save(update_fields=("next_run", "error"))
        elif action == "disconnect" and connection:
            connection.encrypted_token = ""
            connection.automatic = False
            connection.next_run = None
            connection.error = ""
            connection.save(
                update_fields=("encrypted_token", "automatic", "next_run", "error")
            )
        else:
            return error("Najpierw skonfiguruj połączenie z KSeF.")
    return JsonResponse({"ok": True})
