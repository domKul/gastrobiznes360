import io
import json
import re
from datetime import date, timedelta
from decimal import InvalidOperation
from zipfile import BadZipFile

from django.conf import settings
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import transaction
from django.http import FileResponse, Http404, JsonResponse
from django.shortcuts import get_object_or_404
from django.urls import path
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.static import serve

from .admin import admin_site
from .audit import delete_documents, record
from .categories import CATEGORIES, invoice_direction, rule_key
from .inventory import inventory_preview, inventory_totals
from .jobs import enqueue, post_document
from .ksef_views import ksef_api
from .models import AuditEvent, Invoice, Period, Restaurant
from .parser import Invalid, cents, finalize
from .photo_invoice import is_photo, photo_preview, reviewed_photo
from .recipe_views import recipe_api, recipe_photo
from .roles import role_of

Action = AuditEvent.Action


def error(message):
    return JsonResponse({"error": message}, status=400)


def setup_allowed(req):
    return (
        not User.objects.exists()
        and req.META.get("REMOTE_ADDR") in ("127.0.0.1", "::1")
        and req.get_host().split(":")[0] in ("localhost", "127.0.0.1")
    )


def account_profile(user):
    return {
        "firstName": user.first_name,
        "lastName": user.last_name,
        "username": user.get_username(),
        "displayName": user.get_full_name() or user.get_username(),
    }


@never_cache
@ensure_csrf_cookie
def session(req):
    if req.method == "POST":
        if req.POST.get("action") == "logout":
            if req.user.is_authenticated:
                record(req.user, Action.LOGOUT)
            logout(req)
        else:
            if cache.get("failed", 0) >= 7:
                return error("Odczekaj minutę przed kolejną próbą.")
            email = req.POST.get("email", "").strip().lower()
            password = req.POST.get("password", "")
            with transaction.atomic():
                if req.POST.get("action") == "create" and setup_allowed(req):
                    try:
                        validate_email(email)
                    except ValidationError:
                        return error("Podaj poprawny adres e-mail.")
                    if len(password) < 12 or len(email) > 150:
                        return error(
                            "Hasło powinno mieć przynajmniej 12 znaków. Maksymalna długość adresu to 150 znaków."
                        )
                    User.objects.create_user(
                        username=email, email=email, password=password
                    )
            user = authenticate(req, username=email, password=password)
            if not user:
                cache.set("failed", cache.get("failed", 0) + 1, 60)
                return error("Nieprawidłowy e-mail lub hasło.")
            cache.delete("failed")
            login(req, user)
            req.session.set_expiry(
                timezone.now() + timedelta(seconds=settings.SESSION_COOKIE_AGE)
            )
            record(user, Action.LOGIN)
    return JsonResponse(
        {
            "logged": req.user.is_authenticated,
            "setup": setup_allowed(req),
            "admin": req.user.is_superuser,
            "role": role_of(req.user) if req.user.is_authenticated else None,
            "profile": account_profile(req.user) if req.user.is_authenticated else None,
        }
    )


def api(req, action):
    if not req.user.is_authenticated:
        return JsonResponse({"error": "Zaloguj się ponownie."}, status=401)
    if req.method == "POST" and action == "profile":
        first_name = req.POST.get("firstName", "").strip()
        last_name = req.POST.get("lastName", "").strip()
        if not (1 <= len(first_name) <= 150 and 1 <= len(last_name) <= 150):
            return error("Podaj imię i nazwisko. Każde pole może mieć do 150 znaków.")
        req.user.first_name = first_name
        req.user.last_name = last_name
        req.user.save(update_fields=["first_name", "last_name"])
        return JsonResponse(account_profile(req.user))
    places = (
        Restaurant.objects.all()
        if req.user.is_superuser
        else Restaurant.objects.filter(users=req.user)
    )
    if req.method == "POST" and action == "password":
        if not req.user.check_password(req.POST.get("old", "")):
            return error("Obecne hasło jest nieprawidłowe.")
        password = req.POST.get("password", "")
        if password != req.POST.get("repeat") or password == req.POST.get("old"):
            return error("Podaj dwukrotnie takie samo nowe hasło, inne od obecnego.")
        try:
            validate_password(password, req.user)
        except ValidationError:
            return error("Nowe hasło powinno mieć co najmniej 10 znaków.")
        req.user.set_password(password)
        with transaction.atomic():
            req.user.save(update_fields=["password"])
            record(req.user, Action.PASSWORD)
        update_session_auth_hash(req, req.user)
        return JsonResponse({"ok": True})
    if req.method == "GET" and action == "restaurants":
        restaurants = places.prefetch_related("users__groups").order_by("id")
        return JsonResponse(
            {
                "places": [
                    {
                        "id": place.pk,
                        "name": place.name,
                        "nip": place.nip,
                        "owners": sorted(
                            {
                                user.get_full_name()
                                for user in place.users.all()
                                if user.is_active
                                and user.first_name
                                and user.last_name
                                and role_of(user) == "owner"
                            }
                        ),
                    }
                    for place in restaurants
                ],
                "categories": CATEGORIES,
                "canCreate": role_of(req.user) != "owner"
                or not Restaurant.objects.exists(),
            }
        )
    if req.method == "POST" and action == "new":
        if role_of(req.user) == "owner" and Restaurant.objects.exists():
            return JsonResponse(
                {"error": "Dodawanie restauracji jest dostępne dla administratorów."},
                status=403,
            )
        name = req.POST.get("name", "").strip()
        nip = req.POST.get("nip", "").strip()
        if not name or len(name) > 100 or not re.fullmatch(r"(\d{10})?", nip):
            return error("Wpisz nazwę i opcjonalnie dziesięciocyfrowy NIP.")
        with transaction.atomic():
            restaurant = Restaurant.objects.create(name=name, nip=nip)
            restaurant.users.add(req.user)
            record(req.user, Action.RESTAURANT, restaurant)
        return JsonResponse({"id": restaurant.pk})
    p = req.GET if req.method == "GET" else req.POST
    if not p.get("place", "").isdigit():
        return error("Wybierz restaurację.")
    place = get_object_or_404(places, pk=p["place"])
    q = Invoice.objects.filter(restaurant=place)
    if action == "report" and req.method == "GET":
        docs = list(
            q.order_by("-id").values("id", "name", "info", "status", "reason", "batch")
        )
        for doc in docs:
            if "inventory" in doc["info"]:
                doc["info"]["stockTotals"] = inventory_totals(doc["info"]["inventory"])
            elif doc["info"].get("lines"):
                info = doc["info"]
                info["direction"] = info.get("direction") or invoice_direction(
                    info, place.nip
                )
                if info["direction"] == "sale":
                    info.pop("buyerMismatch", None)
                if info["direction"] == "unknown" and doc["status"] == "ok":
                    doc["status"] = "review"
                    doc["reason"] = (
                        "Wybierz zakup lub sprzedaż, aby uwzględnić dokument w raporcie."
                    )
        periods = list(
            Period.objects.filter(restaurant=place).values("start", "end", "values")
        )
        return JsonResponse({"docs": docs, "periods": periods})
    if req.method == "GET" and action == "source":
        doc = get_object_or_404(q, pk=p.get("id"))
        return FileResponse(
            io.BytesIO(doc.source),
            as_attachment=True,
            filename=doc.name,
            content_type="application/octet-stream",
        )
    if req.method == "GET" and action == "photo-preview":
        doc = get_object_or_404(q, pk=p.get("id"))
        if not is_photo(doc.name):
            raise Http404
        try:
            response = FileResponse(
                photo_preview(doc.name, doc.source), content_type="image/jpeg"
            )
        except Invalid:
            raise Http404 from None
        response["Cache-Control"] = "private, no-store"
        return response
    if req.method != "POST":
        raise Http404
    if action == "inventory":
        file = req.FILES.get("file")
        if (
            not file
            or file.size > 15_000_000
            or not file.name.lower().endswith(".xlsx")
        ):
            return error("Wybierz plik XLSX do 15 MB.")
        try:
            return JsonResponse(inventory_preview(file.read()))
        except Invalid as exc:
            return error(str(exc))
        except (ValueError, KeyError, BadZipFile, InvalidOperation, OSError):
            return error("Sprawdź format skoroszytu i wartości netto.")
    if action == "upload":
        files = req.FILES.getlist("files")
        if sum(f.size for f in files) > 100_000_000:
            return error("Maksymalny rozmiar przesyłki to 100 MB.")
        try:
            with transaction.atomic():
                batch = enqueue(place, ((file.name, file.read()) for file in files))
                record(
                    req.user,
                    Action.UPLOAD,
                    place,
                    import_id=batch,
                    pliki=[file.name for file in files],
                    dokumenty=q.filter(batch=batch).count(),
                )
        except Invalid as exc:
            return error(str(exc))
        except (BadZipFile, RuntimeError, NotImplementedError):
            return error(
                "Nie udało się rozpakować ZIP. Sprawdź, czy archiwum jest poprawne i bez hasła."
            )
        return JsonResponse({"batch": batch})
    if action == "stock":
        try:
            start, end = date.fromisoformat(p["start"]), date.fromisoformat(p["end"])
            kind = p["kind"]
            pk = int(p["id"])
            if (
                start > end
                or kind not in {"opening", "intermediate", "closing"}
                or not 0 < pk < 2**63
            ):
                raise ValueError
        except (ValueError, KeyError):
            return error("Wybierz prawidłowy okres i rodzaj inwentury.")
        with transaction.atomic():
            Restaurant.objects.select_for_update().get(pk=place.pk)
            docs = q.select_for_update().filter(status="inventory")
            doc = get_object_or_404(docs, pk=pk)
            assignment = {
                "start": start.isoformat(),
                "end": end.isoformat(),
                "kind": kind,
            }
            if kind != "intermediate":
                for previous in docs.filter(info__stockAssignment=assignment).exclude(
                    pk=pk
                ):
                    previous.info.pop("stockAssignment")
                    previous.save(update_fields=["info"])
            doc.info["stockAssignment"] = assignment
            doc.save(update_fields=["info"])
            record(req.user, Action.STOCK, place, plik=doc.name, **assignment)
        return JsonResponse({"ok": True})
    if action == "period":
        try:
            start, end = date.fromisoformat(p["start"]), date.fromisoformat(p["end"])
            values = {
                k: cents(p[k]) for k in ["sales", "opening", "closing"] if p.get(k)
            }
            if start > end or any(v < 0 for v in values.values()):
                raise ValueError
        except (ValueError, InvalidOperation, KeyError):
            return error("Sprawdź zakres dat i wartości netto.")
        with transaction.atomic():
            Period.objects.update_or_create(
                restaurant=place, start=start, end=end, defaults={"values": values}
            )
            record(
                req.user, Action.PERIOD, place, od=start.isoformat(), do=end.isoformat()
            )
        return JsonResponse({"ok": True})
    if action == "delete":
        try:
            ids = json.loads(p.get("ids", ""))
        except ValueError:
            return error("Wybierz dokumenty do usunięcia.")
        if (
            not isinstance(ids, list)
            or not ids
            or any(type(pk) is not int or not 0 < pk < 2**63 for pk in ids)
        ):
            return error("Wybierz dokumenty do usunięcia.")
        with transaction.atomic():
            selection = q.filter(pk__in=set(ids))
            locked = list(
                selection.select_for_update()
                .only("id", "name", "status")
                .order_by("pk")
            )
            if len(locked) != len(set(ids)) or any(
                doc.status == "reading" for doc in locked
            ):
                return error(
                    "Lista się zmieniła lub trwa odczyt dokumentu. Odśwież i ponów wybór."
                )
            delete_documents(req.user, place, locked, selection)
        return JsonResponse({"ok": True})
    if action == "photo-invoice":
        direction = p.get("direction")
        if direction not in ("purchase", "sale"):
            return error("Wybierz, czy to faktura zakupowa, czy sprzedażowa.")
        with transaction.atomic():
            list(
                Restaurant.objects.select_for_update()
                .order_by("pk")
                .values_list("pk", flat=True)
            )
            doc = get_object_or_404(
                q.select_for_update(), pk=p.get("id"), status="review"
            )
            if not doc.info.get("photoDraft"):
                return error(
                    "Ten dokument nie oczekuje na sprawdzenie odczytu zdjęcia."
                )
            try:
                info = reviewed_photo(p, doc.info)
                inferred = invoice_direction(info, place.nip)
                if inferred != "unknown" and inferred != direction:
                    return error("Rodzaj faktury nie zgadza się z NIP-em restauracji.")
                info = finalize(info, doc.source)
            except Invalid as exc:
                return error(str(exc))
            except (ValueError, InvalidOperation):
                return error("Sprawdź pozycje i kwoty netto na fakturze.")
            post_document(doc, info, confirmed_direction=direction)
            if doc.status == "ok":
                record(
                    req.user,
                    Action.APPROVE,
                    place,
                    id=doc.pk,
                    plik=doc.name,
                    rodzaj=direction,
                )
        return JsonResponse({"ok": True, "status": doc.status})
    if action == "change":
        with transaction.atomic():
            doc = get_object_or_404(q.select_for_update(), pk=p.get("id"))
            if p.get("mode") == "delete":
                if doc.status == "reading":
                    return error("Trwa odczyt. Ponów usunięcie po zakończeniu.")
                delete_documents(req.user, place, [doc], q.filter(pk=doc.pk))
                return JsonResponse({"ok": True})
            if doc.status in ("queue", "reading", "duplicate"):
                return error("Nie można zmienić tego dokumentu.")
            if p.get("mode") == "ignore":
                doc.status = "ignored"
                audit_action = Action.EXCLUDE
            elif p.get("mode") == "restore" and doc.status == "ignored":
                if (
                    q.exclude(pk=doc.id)
                    .exclude(status__in=["ignored", "duplicate"])
                    .filter(identity=doc.identity)
                    .exists()
                    and doc.identity
                ):
                    return error("Ten dokument znajduje się już w rejestrze.")
                if (
                    doc.identity
                    and Invoice.objects.filter(identity=doc.identity)
                    .exclude(restaurant=place)
                    .exclude(status__in=["duplicate", "error", "ignored"])
                    .exists()
                ):
                    doc.info["crossRestaurant"] = True
                    doc.reason = "Faktura jest już przypisana do innej restauracji."
                doc.status = "review" if doc.info else "error"
                audit_action = Action.RESTORE
            elif doc.status in ("review", "ok") and not doc.info.get("blocked"):
                if doc.info.get("photoDraft"):
                    return error(
                        "Najpierw sprawdź i uzupełnij dane odczytane ze zdjęcia."
                    )
                if (
                    doc.info.get("mismatch")
                    and not (doc.status == "ok" and doc.info.get("mismatchAccepted"))
                    and p.get("confirmMismatch") != "on"
                ):
                    return error(
                        "Potwierdź rozliczenie faktury według sumy odczytanych pozycji."
                    )
                direction = doc.info.get("direction") or invoice_direction(
                    doc.info, place.nip
                )
                if direction == "unknown":
                    direction = p.get("direction")
                if direction not in ("purchase", "sale"):
                    return error("Wybierz, czy to faktura zakupowa, czy sprzedażowa.")
                if (
                    doc.info.get("crossRestaurant")
                    or doc.info.get("sharedNip")
                    or (direction == "purchase" and doc.info.get("buyerMismatch"))
                ) and not p.get("confirmPlace"):
                    return error("Potwierdź przypisanie faktury do tej restauracji.")
                categories = p.getlist("category")
                allowed_categories = set(CATEGORIES)
                if direction == "sale":
                    allowed_categories.add("")
                if len(categories) != len(doc.info["lines"]) or not all(
                    c in allowed_categories for c in categories
                ):
                    return error("Sprawdź kategorię każdej pozycji.")
                doc.info["direction"] = direction
                place.refresh_from_db()
                for line, cat in zip(doc.info["lines"], categories):
                    if p.get("remember") and cat and line["category"] != cat:
                        place.rules[rule_key(doc.info, line)] = cat
                    line["category"] = cat
                place.save()
                if doc.info.get("mismatch"):
                    doc.info["mismatchAccepted"] = True
                doc.status = "ok"
                audit_action = Action.APPROVE
                doc.reason = ""
            else:
                return error("Wyklucz dokument i prześlij poprawiony plik.")
            doc.save()
            record(
                req.user,
                audit_action,
                place,
                id=doc.pk,
                plik=doc.name,
                rodzaj=doc.info.get("direction"),
            )
        return JsonResponse({"ok": True})
    raise Http404


out = settings.ROOT / "frontend" / "out"
urlpatterns = [
    path("admin/", admin_site.urls),
    path("assets/<path:path>", serve, {"document_root": settings.STATIC_ROOT}),
    path("api/session", session),
    path("api/ksef", ksef_api),
    path("api/recipes", recipe_api),
    path("api/recipes/<int:recipe_id>", recipe_api),
    path("api/recipes/<int:recipe_id>/photo", recipe_photo),
    path("api/<str:action>", api),
    path("", serve, {"document_root": out, "path": "index.html"}),
    path("_next/<path:path>", serve, {"document_root": out / "_next"}),
    path(
        "orto.png",
        serve,
        {"document_root": settings.ROOT / "static", "path": "orto.png"},
    ),
]
