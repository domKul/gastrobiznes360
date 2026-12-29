import hashlib
import uuid
from datetime import timedelta
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from django.db import transaction
from django.utils import timezone

from .categories import classify, invoice_direction, rule_key
from .models import Invoice, Restaurant
from .parser import Invalid, NoInvoiceTable, parse_all
from .inventory import inventory_preview
from .photo_invoice import combine_readings, complete_reading, is_photo, scan_photo
from .sales import sales_report


def unpack(files):
    count = 0
    size = 0
    for name, data in files:
        if name.lower().endswith(".zip"):
            with ZipFile(BytesIO(data)) as z:
                for f in z.infolist():
                    if (
                        f.is_dir()
                        or f.filename.startswith("__MACOSX/")
                        or Path(f.filename).name.startswith(".")
                    ):
                        continue
                    size += f.file_size
                    count += 1
                    if size > 100_000_000 or f.file_size > 15_000_000 or count > 250:
                        raise Invalid(
                            "Limit paczki to 250 dokumentów, 15 MB na plik i 100 MB łącznie."
                        )
                    yield Path(f.filename).name, z.read(f)
        else:
            count += 1
            size += len(data)
            if size > 100_000_000 or len(data) > 15_000_000 or count > 250:
                raise Invalid(
                    "Limit paczki to 250 dokumentów, 15 MB na plik i 100 MB łącznie."
                )
            yield Path(name).name, data


def enqueue(restaurant, files):
    batch = uuid.uuid4().hex
    with transaction.atomic():
        for name, data in unpack(files):
            digest = hashlib.sha256(data).hexdigest()
            duplicate = (
                Invoice.objects.filter(restaurant=restaurant, digest=digest)
                .exclude(status__in=["duplicate", "error", "ignored"])
                .exists()
            )
            duplicate = duplicate and not name.lower().endswith(".xlsx")
            Invoice.objects.create(
                name=name[:255],
                restaurant=restaurant,
                digest=digest,
                batch=batch,
                source=data,
                status="duplicate" if duplicate else "queue",
                reason="Taki plik już zaimportowano." if duplicate else "",
            )
        if not Invoice.objects.filter(batch=batch).exists():
            raise Invalid("Brak dokumentów.")
    return batch


def process_next():
    with transaction.atomic():
        job = (
            Invoice.objects.select_for_update()
            .filter(status="queue")
            .order_by("id")
            .first()
        )
        if job is None:
            job = Invoice.objects.filter(
                status="reading", updated__lt=timezone.now() - timedelta(minutes=5)
            ).first()
        if job is None:
            return False
        job.status = "reading"
        job.save()
    try:
        raw = bytes(job.source)
        if is_photo(job.name):
            info = scan_photo(job.name, raw)
            if job.info.get("photoDraft"):
                info = combine_readings(info, job.info)
            job.info = info
            job.status = "review"
            job.reason = (
                "Sprawdź odczytane dane i zatwierdź fakturę."
                if complete_reading(info)
                else "Odczyt jest częściowy. Porównaj zaznaczone pola ze zdjęciem."
                if info["lines"] or info["date"] or info["number"]
                else "Nie udało się odczytać danych. Ponów odczyt lub zrób wyraźniejsze zdjęcie."
            )
            job.save(update_fields=["info", "status", "reason", "updated"])
            return True
        daily_sales = sales_report(job.name, raw)
        if daily_sales is not None:
            with transaction.atomic():
                if (
                    not Restaurant.objects.select_for_update()
                    .filter(pk=job.restaurant_id)
                    .exists()
                ):
                    return True
                duplicate = Invoice.objects.filter(
                    restaurant_id=job.restaurant_id,
                    digest=job.digest,
                    status="sales_report",
                ).exists()
                if duplicate:
                    job.status = "duplicate"
                    job.reason = "Ten raport sprzedaży jest już w rejestrze."
                else:
                    job.info = {
                        "dailySales": daily_sales,
                        "total": sum(day["value"] for day in daily_sales),
                    }
                    job.status = "sales_report"
                job.save()
            return True
        try:
            documents = parse_all(job.name, raw)
        except NoInvoiceTable:
            preview = inventory_preview(bytes(job.source), detect=True)
            job.info = {"inventory": preview}
            job.status = "inventory"
            Invoice.objects.filter(pk=job.pk).update(
                info=job.info,
                status=job.status,
                reason="Spis magazynowy gotowy do przypisania do okresu.",
                updated=timezone.now(),
            )
            return True
    except Exception as exc:  # noqa: BLE001 - Jeden wadliwy dokument nie zatrzymuje całej kolejki.
        job.reason = (
            str(exc)
            if isinstance(exc, Invalid)
            else "Nie udało się odczytać dokumentu. Sprawdź format, kolumny lub hasło do pliku."
        )
        Invoice.objects.filter(pk=job.pk).update(
            status="error", reason=job.reason, updated=timezone.now()
        )
        return True

    with transaction.atomic():
        # Serialize identity checks across restaurants before posting any document.
        list(
            Restaurant.objects.select_for_update()
            .order_by("pk")
            .values_list("pk", flat=True)
        )
        if not Invoice.objects.filter(pk=job.pk).exists():
            return True
        for i, info in enumerate(documents):
            row = (
                job
                if i == 0
                else Invoice(
                    restaurant=job.restaurant,
                    name=job.name,
                    source=job.source,
                    digest=job.digest,
                    batch=job.batch,
                )
            )
            if job.info.get("fromKsef"):
                info.update(ksef=job.info["ksef"], fromKsef=True)
            post_document(row, info)
    return True


def post_document(job, info, *, confirmed_direction=None):
    r = Restaurant.objects.get(pk=job.restaurant_id)
    problems = []
    if info.get("warning"):
        problems.append(info["warning"])
    direction = invoice_direction(info, r.nip)
    if direction == "unknown" and confirmed_direction:
        direction = confirmed_direction
        if r.nip and info.get("buyer") and direction == "purchase":
            info["buyerMismatch"] = info["buyer"] != r.nip
            if info["buyerMismatch"]:
                problems.append(
                    "NIP nabywcy różni się od NIP-u restauracji. Potwierdź przypisanie."
                )
    info["direction"] = direction
    if direction == "unknown":
        problems.append(
            "Nie ustalono rodzaju faktury po NIP-ie. Wybierz zakup lub sprzedaż."
        )
    elif (
        not info.get("fromKsef")
        and Restaurant.objects.filter(nip=r.nip).exclude(pk=r.pk).exists()
    ):
        info["sharedNip"] = True
        problems.append("Kilka restauracji ma ten NIP. Potwierdź wybór.")
    for line in info["lines"]:
        category = classify(line["name"])
        if direction == "sale" and category not in ("Żywność", "Bar i napoje"):
            category = ""
        line["category"] = r.rules.get(rule_key(info, line), category)
    if direction != "sale" and any(not line["category"] for line in info["lines"]):
        problems.append("Wybierz brakujące kategorie.")
    job.identity = info.pop("identity")
    other = (
        Invoice.objects.filter(restaurant=r, identity=job.identity)
        .exclude(pk=job.pk)
        .exclude(status__in=["ignored", "duplicate"])
        .first()
    )
    foreign = (
        Invoice.objects.filter(identity=job.identity)
        .exclude(restaurant=r)
        .exclude(status__in=["ignored", "duplicate", "error"])
        .select_related("restaurant")
        .first()
    )
    if foreign:
        info["crossRestaurant"] = foreign.restaurant_id
        problems.append(
            "Ta faktura została już dodana w innej restauracji. Potwierdź przypisanie również tutaj."
        )
    job.info = info
    job.status = "review" if problems else "ok"
    job.reason = " ".join(problems)
    if other:
        job.status = "duplicate"
        job.reason = "Ten numer dokumentu od dostawcy już istnieje. Sprawdź zgodność."
        if other.info["total"] != info["total"]:
            job.status = "review"
            info["blocked"] = True
            job.reason = "Istnieje faktura z tym samym numerem i inną kwotą."
    job.save()
