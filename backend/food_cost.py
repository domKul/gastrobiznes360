from datetime import date, timedelta

from .categories import CATEGORIES


def food_cost_summary(start, end, docs, periods, analytics, statuses):
    period = dict(periods[0]["values"]) if periods else {}
    stocks = [
        (doc, doc["info"]["stockAssignment"])
        for doc in docs
        if doc["status"] == "inventory"
        and doc["info"].get("stockAssignment")
        and doc["info"].get("stockTotals")
    ]

    def boundary(kind, key, day, adjacent_kind, adjacent_key, adjacent_day):
        for doc, assignment in stocks:
            if (
                assignment["kind"] == kind
                and assignment["start"] == start
                and assignment["end"] == end
            ):
                return doc
        if kind in period:
            return None
        for doc, assignment in stocks:
            if assignment["kind"] == kind and assignment[key] == day:
                return doc
        for doc, assignment in stocks:
            if (
                assignment["kind"] == adjacent_kind
                and assignment[adjacent_key] == adjacent_day
            ):
                return doc
        return None

    first, last = date.fromisoformat(start), date.fromisoformat(end)
    boundary_stocks = {
        "opening": boundary(
            "opening",
            "start",
            start,
            "closing",
            "end",
            (first - timedelta(days=1)).isoformat(),
        ),
        "closing": boundary(
            "closing",
            "end",
            end,
            "opening",
            "start",
            (last + timedelta(days=1)).isoformat(),
        ),
    }
    stock_ids = {}
    stock_incomplete = False
    for kind, doc in boundary_stocks.items():
        if doc is not None:
            totals = doc["info"]["stockTotals"]
            period[kind] = totals["food"]
            stock_ids[kind] = doc["id"]
            stock_incomplete |= bool(totals["food_missing"])

    sales_source = None
    if analytics["posDays"]:
        period["sales"] = analytics["posSales"]
        sales_source = "pos"
    elif "sales" in period:
        sales_source = "manual"
    elif analytics["invoiceFoodSales"] is not None:
        period["sales"] = analytics["invoiceFoodSales"]
        sales_source = "invoices"

    purchases = analytics["categories"]
    food = purchases.get(CATEGORIES[0], 0)
    used = None
    if "opening" in period and "closing" in period:
        used = period["opening"] + food - period["closing"]
    sales = period.get("sales")
    period_days = (last - first).days + 1
    missing = [key for key in ("opening", "closing", "sales") if key not in period]
    ratio = None
    ratio_unavailable = None
    if missing:
        ratio_unavailable = "missing_data"
    elif sales <= 0:
        ratio_unavailable = "nonpositive_sales"
    elif used < 0:
        ratio_unavailable = "negative_cost"
    else:
        ratio = (100 * used) / sales
    return {
        "start": start,
        "end": end,
        "period": period,
        "purchaseCount": analytics["purchaseCount"],
        "total": sum(purchases.values()),
        "food": food,
        "used": used,
        "ratio": ratio,
        "ratioUnavailable": ratio_unavailable,
        "stockIds": stock_ids,
        "stockIncomplete": stock_incomplete,
        "salesSource": sales_source,
        "posDays": analytics["posDays"],
        "periodDays": period_days,
        "missing": missing,
        "partial": bool(
            stock_incomplete
            or (not sales_source and analytics["unclassifiedSales"])
            or (sales_source == "pos" and analytics["posDays"] < period_days)
            or any(
                statuses.get(status) for status in ("review", "error", "queue", "reading")
            )
        ),
    }
