import re
from collections import defaultdict
from datetime import date
from math import isfinite

from django.db import connection
from django.db.models import Case, CharField, Count, F, Max, Q, Value, When
from django.db.models.expressions import RawSQL
from django.db.models.fields.json import KeyTextTransform
from django.db.models.functions import Coalesce, NullIf, Replace, Substr
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils.cache import add_never_cache_headers

from .categories import CATEGORIES, invoice_direction
from .food_cost import food_cost_summary
from .inventory import inventory_totals
from .models import Period

PAGE_SIZE = 40
FIELDS = ("id", "name", "info", "status", "reason", "batch")
FOOD = CATEGORIES[0]
SUMMARY_FIELDS = ("date", "number", "seller", "direction", "total", "stockAssignment")


def failure(message):
    return JsonResponse({"error": message}, status=400)


def read_range(params):
    start, end = (date.fromisoformat(params.get(key, "")) for key in ("start", "end"))
    if not date(1900, 1, 1) <= start <= end <= date(2100, 12, 31):
        raise ValueError
    return start.isoformat(), end.isoformat()


def text(key):
    return Coalesce(KeyTextTransform(key, "info"), Value(""), output_field=CharField())


def reporting_scope(query, nip):
    def normalized(key):
        return Replace(Replace(text(key), Value("-"), Value("")), Value(" "), Value(""))

    has_lines = Q(info__lines__isnull=False) & ~Q(info__lines=[])
    query = query.annotate(
        report_date=NullIf(
            KeyTextTransform("date", "info"), Value(""), output_field=CharField()
        ),
        report_vendor=normalized("vendor"),
        report_buyer=normalized("buyer"),
    )
    direction = (
        Case(
            When(Q(report_buyer=nip) & ~Q(report_vendor=nip), then=Value("purchase")),
            When(Q(report_vendor=nip) & ~Q(report_buyer=nip), then=Value("sale")),
            default=Value("unknown"),
        )
        if nip
        else Value("unknown")
    )
    return query.annotate(
        report_direction=Coalesce(
            NullIf(
                KeyTextTransform("direction", "info"),
                Value(""),
                output_field=CharField(),
            ),
            Case(
                When(has_lines, then=direction),
                default=Value(""),
                output_field=CharField(),
            ),
        ),
    ).annotate(
        report_status=Case(
            When(
                has_lines & Q(status="ok", report_direction="unknown"),
                then=Value("review"),
            ),
            default=F("status"),
        )
    )


def within(query, start, end):
    return query.filter(
        Q(report_date__isnull=True) | Q(report_date__range=(start, end))
    )


def document_data(row, nip, *, compact=False, category=""):
    info = row["info"]
    if "inventory" in info:
        info["stockTotals"] = inventory_totals(info["inventory"])
    elif info.get("lines"):
        info["direction"] = info.get("direction") or invoice_direction(info, nip)
        if info["direction"] == "sale":
            info.pop("buyerMismatch", None)
        if info["direction"] == "unknown" and row["status"] == "ok":
            row["status"] = "review"
            row["reason"] = (
                "Wybierz zakup lub sprzedaż, aby uwzględnić dokument w raporcie."
            )
    if compact:
        if category and info.get("lines") is not None:
            row["categoryValue"] = sum(
                line["value"]
                for line in info["lines"]
                if line.get("category") == category
            )
        row["info"] = {
            key: value
            for key, value in info.items()
            if key in SUMMARY_FIELDS or key == "stockTotals"
        }
    return row


def get_document(query, place, params):
    pk = params.get("id", "")
    if not pk.isdecimal() or len(pk) > 18:
        return failure("Wybierz dokument.")
    return JsonResponse(
        document_data(get_object_or_404(query.values(*FIELDS), pk=pk), place.nip)
    )


def old_report(query, place):
    return {
        "docs": [
            document_data(row, place.nip)
            for row in query.order_by("-id").values(*FIELDS)
        ],
        "periods": list(
            Period.objects.filter(restaurant=place).values("start", "end", "values")
        ),
    }


def aggregate(query, *, monthly=False):
    bucket = Substr("report_date", 1, 7) if monthly else F("report_date")
    query = query.annotate(report_bucket=bucket)
    if connection.vendor == "postgresql":
        sql, params = (
            query.order_by()
            .values("report_bucket", "report_direction", "info")
            .query.sql_with_params()
        )
        with connection.cursor() as cursor:
            cursor.execute(
                f"""
                WITH invoices AS ({sql})
                SELECT report_bucket, report_direction, NULL, count(*),
                       COALESCE(sum((info->>'total')::numeric), 0)
                FROM invoices GROUP BY report_bucket, report_direction
                UNION ALL
                SELECT report_bucket, report_direction, COALESCE(item->>'category', ''),
                       count(*), COALESCE(sum((item->>'value')::numeric), 0)
                FROM invoices
                CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(info->'lines') = 'array' THEN info->'lines' ELSE '[]'::jsonb END) item
                GROUP BY report_bucket, report_direction, item->>'category'
                """,
                params,
            )
            return cursor.fetchall()

    grouped = defaultdict(lambda: [0, 0])
    for day, direction, info in query.values_list(
        "report_bucket", "report_direction", "info"
    ).iterator():
        totals = grouped[day, direction, None]
        totals[0] += 1
        totals[1] += info.get("total", 0)
        for line in info.get("lines", []):
            totals = grouped[day, direction, line.get("category") or ""]
            totals[0] += 1
            totals[1] += line.get("value", 0)
    return [(*key, *values) for key, values in grouped.items()]


def period_totals(query, start, end):
    purchases = sales = sales_total = unclassified = food_sales = food_sale_lines = 0
    categories = defaultdict(int)
    daily = defaultdict(lambda: [0, 0])
    monthly = (date.fromisoformat(end) - date.fromisoformat(start)).days >= 120
    for day, direction, category, count, value in aggregate(
        query.filter(report_status="ok"), monthly=monthly
    ):
        amount = int(value)
        if direction == "sale":
            if category is None:
                sales += count
                sales_total += amount
            elif category == FOOD:
                food_sales += amount
                food_sale_lines += count
            elif category not in CATEGORIES:
                unclassified += count
        elif direction != "unknown":
            if category is None:
                purchases += count
                if day:
                    daily[day][0] += amount
            elif category in CATEGORIES:
                categories[category] += amount
                if day and category == FOOD:
                    daily[day][1] += amount

    pos = {}
    for info in (
        query.filter(status="sales_report")
        .order_by("id")
        .values_list("info", flat=True)
        .iterator()
    ):
        for day in info.get("dailySales", []):
            if start <= day["date"] <= end:
                pos[day["date"]] = day["value"]
    return {
        "purchaseCount": purchases,
        "salesCount": sales,
        "salesTotal": sales_total if sales else None,
        "unclassifiedSales": unclassified,
        "invoiceFoodSales": food_sales
        if not unclassified and food_sale_lines
        else None,
        "posSales": sum(pos.values()),
        "posDays": len(pos),
        "categories": categories,
        "monthly": monthly,
        "daily": [
            {
                "date": day + "-01" if monthly else day,
                "value": values[0],
                "food": values[1],
            }
            for day, values in sorted(daily.items())
        ],
    }


def report_periods(place, start, end):
    return list(
        Period.objects.filter(restaurant=place, start=start, end=end).values(
            "start", "end", "values"
        )
    )


def report_documents(query, place, include):
    return [
        document_data(row, place.nip, compact=True)
        for row in query.filter(include).order_by("-id").values(*FIELDS).iterator()
    ]


def food_cost_report(query, place, params):
    try:
        start, end = read_range(params)
    except ValueError:
        return failure("Wybierz prawidłowy okres raportu.")
    response = JsonResponse(food_cost_data(query, place, start, end))
    add_never_cache_headers(response)
    return response


def food_cost_data(query, place, start, end):
    query = reporting_scope(query, place.nip)
    scoped = within(query, start, end)
    statuses = dict(
        scoped.order_by().values_list("report_status").annotate(n=Count("pk"))
    )
    figures = food_cost_summary(
        start,
        end,
        report_documents(query, place, Q(status="inventory")),
        report_periods(place, start, end),
        period_totals(scoped, start, end),
        statuses,
    )
    figures.pop("stockIds")
    return {
        "restaurant": {"id": place.pk, "name": place.name},
        "currency": "PLN",
        "amountUnit": "grosz",
        **figures,
    }


def dashboard(query, place, params):
    if "start" not in params and "end" not in params:
        return JsonResponse(old_report(query, place))
    try:
        start, end = read_range(params)
    except ValueError:
        return failure("Wybierz prawidłowy okres raportu.")

    query = reporting_scope(query, place.nip)
    scoped = within(query, start, end)
    statuses = dict(
        query.order_by().values_list("report_status").annotate(n=Count("pk"))
    )
    selected_statuses = dict(
        scoped.order_by().values_list("report_status").annotate(n=Count("pk"))
    )
    latest = query.filter(report_status="ok").aggregate(value=Max("report_date"))[
        "value"
    ]
    last_purchase = (
        query.filter(report_status="ok")
        .exclude(report_direction__in=("sale", "unknown"))
        .aggregate(value=Max("report_date"), count=Count("pk"))
    )
    if not latest and params.get("initial") == "1":
        latest = max(
            (
                line["date"]
                for info in query.filter(status="sales_report")
                .values_list("info", flat=True)
                .iterator()
                for line in info.get("dailySales", [])
            ),
            default=None,
        )

    batch = (
        params.get("batch", "")[:32]
        or query.filter(status__in=("queue", "reading"))
        .order_by("-id")
        .values_list("batch", flat=True)
        .first()
    )
    extras = Q(status="inventory")
    if batch:
        extras |= Q(batch=batch)
    docs = report_documents(query, place, extras)
    months = list(
        query.exclude(report_date__isnull=True)
        .annotate(month=Substr("report_date", 1, 7))
        .order_by("-month")
        .values_list("month", flat=True)
        .distinct()
    )
    all_issues = statuses.get("review", 0) + statuses.get("error", 0)
    running = statuses.get("queue", 0) + statuses.get("reading", 0)
    issues = selected_statuses.get("review", 0) + selected_statuses.get("error", 0)
    revision = query.aggregate(updated=Max("updated"))["updated"]
    periods = report_periods(place, start, end)
    analytics = period_totals(scoped, start, end)
    return JsonResponse(
        {
            "docs": docs,
            "periods": periods,
            "analytics": analytics,
            "foodCost": food_cost_summary(
                start, end, docs, periods, analytics, selected_statuses
            ),
            "metadata": {
                "latest": latest,
                "lastPurchase": last_purchase["value"],
                "purchaseCount": last_purchase["count"],
                "months": months,
                "issues": issues,
                "allIssues": all_issues,
                "running": running,
                "periodPending": selected_statuses.get("queue", 0)
                + selected_statuses.get("reading", 0),
                "batch": batch,
                "revision": f"{sum(statuses.values())}:{revision}",
            },
        }
    )


def filter_documents(query, category, needle):
    if not (category or needle):
        return query
    if connection.vendor != "postgresql":

        def matches(row):
            lines = row["info"].get("lines", [])
            return (
                not category or any(line.get("category") == category for line in lines)
            ) and (not needle or needle in search_text(row).lower())

        return query.filter(
            pk__in=[
                row["id"]
                for row in query.values("id", "name", "info").iterator()
                if matches(row)
            ]
        )

    # JSON row expansions stay in PostgreSQL, including matching product names.
    clauses, params = [], []
    if category:
        clauses.append(
            "EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(info->'lines') = 'array' THEN info->'lines' ELSE '[]'::jsonb END) item WHERE item->>'category' = %s)"
        )
        params.append(category)
    if needle:
        clauses.append(
            "strpos(lower(concat_ws(' ', name, coalesce(info->>'number',''),"
            " coalesce(info->>'seller',''), (SELECT string_agg(item->>'name', ' ')"
            " FROM jsonb_array_elements(CASE WHEN jsonb_typeof(info->'lines') = 'array' THEN info->'lines' ELSE '[]'::jsonb END) item))), lower(%s)) > 0"
        )
        params.append(needle)
    return query.annotate(report_matches=RawSQL(" AND ".join(clauses), params)).filter(
        report_matches=True
    )


def search_text(row):
    info = row["info"]
    return " ".join(
        [row["name"], info.get("number") or "", info.get("seller") or ""]
        + [line.get("name", "") for line in info.get("lines", [])]
    )


def filtered_registry(query, place, params):
    mode = params.get("mode")
    query = reporting_scope(query, place.nip)
    if mode != "review" and (mode != "docs" or params.get("all") != "1"):
        query = within(query, *read_range(params))
    if mode == "review":
        query = query.filter(report_status__in=("review", "error"))
    elif mode == "home":
        query = query.filter(report_status="ok").exclude(
            report_direction__in=("sale", "unknown")
        )
    elif mode == "docs":
        kind = params.get("type")
        if kind == "inventory":
            query = query.filter(info__inventory__isnull=False)
        elif kind == "pos":
            query = query.filter(info__dailySales__isnull=False)
        elif kind in ("invoice", "purchase", "sale"):
            query = query.filter(
                info__inventory__isnull=True, info__dailySales__isnull=True
            )
            if kind != "invoice":
                query = query.filter(report_direction=kind)
    elif mode != "print":
        raise ValueError
    category = params.get("category", "")
    if category and category not in CATEGORIES:
        raise ValueError
    needle = params.get("query", "").strip().lower()[:300]
    query = filter_documents(query, category, needle)
    sort = (
        F("report_date").asc(nulls_first=True)
        if mode == "print"
        else F("report_date").desc(nulls_last=True)
    )
    return query.order_by(sort, "-id"), category, needle


def registry(query, place, params):
    try:
        scoped, category, needle = filtered_registry(query, place, params)
        offset = int(params.get("offset", "0"))
        if not 0 <= offset < 2**31:
            raise ValueError
    except (ValueError, OverflowError):
        return failure("Sprawdź zakres i filtry dokumentów.")

    if params.get("ids") == "1":
        return JsonResponse(
            {"ids": list(scoped.exclude(status="reading").values_list("pk", flat=True))}
        )
    if params.get("products") == "1" and category:
        return JsonResponse(
            products(scoped, category, needle, params.get("product"), offset)
        )
    if params.get("export") == "1":
        return JsonResponse(
            {
                "docs": [
                    document_data(row, place.nip)
                    for row in scoped.values(*FIELDS).iterator()
                ]
            }
        )

    limit = 5 if params.get("mode") == "home" else PAGE_SIZE
    total = scoped.count()
    category_total = 0
    if category:
        for _, _, kind, _, value in aggregate(scoped.filter(report_status="ok")):
            if kind == category:
                category_total += int(value)
    return JsonResponse(
        {
            "docs": [
                document_data(row, place.nip, compact=True, category=category)
                for row in scoped.values(*FIELDS)[offset : offset + limit]
            ],
            "total": total,
            "selectable": scoped.exclude(status="reading").count(),
            "categoryTotal": category_total,
            "pageSize": limit,
        }
    )


def quantity_of(value):
    clean = re.sub(r"\s", "", str(value or "")).replace(",", ".")
    if not re.fullmatch(r"[-+]?\d+(?:\.\d+)?", clean):
        return None
    number = float(clean)
    return number if isfinite(number) else None


def products(query, category, needle, product_key, offset):
    query = query.filter(report_status="ok").exclude(
        report_direction__in=("sale", "unknown")
    )
    groups = {}
    count = 0
    details = []
    for row in query.values("id", "name", "info").iterator():
        info = row["info"]
        lines = info.get("lines", [])
        corrected = info.get("kind") == "korygująca" or (
            not info.get("kind") and any(line["value"] < 0 for line in lines)
        )
        for index, line in enumerate(lines):
            if line.get("category") != category:
                continue
            name = " ".join(line["name"].split())
            if needle and not any(
                needle in (part or "").lower()
                for part in (name, row["name"], info.get("number"), info.get("seller"))
            ):
                continue
            unit = (line.get("unit") or "").strip().lower().removesuffix(".")
            key = name.lower() + "\x1f" + unit
            if product_key is not None and product_key != key:
                continue
            quantity = quantity_of(line.get("qty"))
            value = line["value"]
            correction = corrected or value < 0 or (quantity or 0) < 0
            if product_key is not None:
                if offset <= count < offset + PAGE_SIZE:
                    details.append(
                        {
                            "invoice": {
                                "id": row["id"],
                                "name": row["name"],
                                "info": {
                                    field: info.get(field)
                                    for field in ("number", "seller", "date")
                                },
                            },
                            "index": index,
                            "quantity": quantity,
                            "value": value,
                            "correction": correction,
                        }
                    )
                count += 1
                continue
            group = groups.setdefault(
                key,
                {
                    "key": key,
                    "name": name,
                    "unit": unit,
                    "quantity": 0,
                    "pricedValue": 0,
                    "total": 0,
                    "missingQuantity": 0,
                    "correction": False,
                },
            )
            group["total"] += value
            group["correction"] |= correction
            if not correction:
                if quantity is None or quantity <= 0:
                    group["missingQuantity"] += 1
                else:
                    group["quantity"] += quantity
                    group["pricedValue"] += value
    if product_key is not None:
        return {"lines": details, "total": count, "pageSize": PAGE_SIZE}
    return {"products": list(groups.values())}
