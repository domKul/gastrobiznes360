from collections import defaultdict
from decimal import Decimal
from io import BytesIO
from zipfile import ZipFile

from openpyxl import load_workbook

from .parser import Invalid, cents, clean, number


NON_FOOD_STOCK = frozenset(
    {
        "bar",
        "bar i napoje",
        "napoje",
        "alkohole",
        "piwo",
        "wino",
        "syropy",
        "kawa",
        "herbata",
        "dodatki do koktajli",
        "dodatki do herbaty",
        "jednorazówki",
        "opakowania",
        "chemia",
        "środki czystości",
        "wyposażenie",
    }
)


def inventory_totals(preview):
    def is_food(entry):
        return all(
            entry[key].strip().casefold() not in NON_FOOD_STOCK
            for key in ("sheet", "kind")
        )

    return {
        "total": sum(group["value"] for group in preview["groups"]),
        "food": sum(group["value"] for group in preview["groups"] if is_food(group)),
        "missing": len(preview.get("missing", [])),
        "food_missing": sum(is_food(entry) for entry in preview.get("missing", [])),
    }


def inventory_preview(data, *, detect=False):
    with ZipFile(BytesIO(data)) as archive:
        if sum(item.file_size for item in archive.infolist()) > 60_000_000:
            raise Invalid("Zbyt duży skoroszyt.")
    workbook = load_workbook(BytesIO(data), read_only=True, data_only=True)
    groups = []
    skipped = []
    missing = []
    try:
        for sheet in workbook:
            if len(workbook.worksheets) > 1 and sheet.title.lower().strip() in {
                "total",
                "razem",
                "podsumowanie",
            }:
                skipped.append(sheet.title)
                continue
            amounts = defaultdict(Decimal)
            columns = {}
            for index, row in enumerate(sheet.values):
                if index > 15000:
                    raise Invalid("Za dużo wierszy w arkuszu.")
                if not columns:
                    headers = {clean(v).lower(): i for i, v in enumerate(row)}
                    for key, names in {
                        "name": ("nazwa", "nazwa produktu", "towar", "produkt"),
                        "value": (
                            "wartość netto [zł]",
                            "wartość netto",
                            "kwota netto",
                            "netto",
                        ),
                        "qty": ("ilość", "ilosc"),
                        "price": (
                            "cena jednostkowa netto [zł]",
                            "cena jednostkowa netto",
                            "cena netto",
                        ),
                        "kind": ("rodzaj towaru", "kategoria", "grupa"),
                    }.items():
                        for name in names:
                            if name in headers:
                                columns[key] = headers[name]
                                break
                    if not {"name", "value"} <= columns.keys() or (
                        detect and not {"qty", "price", "kind"}.intersection(columns)
                    ):
                        columns.clear()
                    continue

                def cell(key):
                    i = columns.get(key)
                    return clean(row[i]) if i is not None and i < len(row) else ""

                name, value = cell("name"), cell("value")
                if not name or name.casefold() in {"razem", "suma", "ogółem"}:
                    continue
                kind = cell("kind") or "Pozostałe"
                amount = amounts[kind]
                if value:
                    amount += number(value)
                elif cell("qty") and cell("price"):
                    amount += number(cell("qty")) * number(cell("price"))
                elif not cell("qty") or number(cell("qty")) != 0:
                    missing.append(
                        {
                            "sheet": sheet.title,
                            "row": index + 1,
                            "name": name,
                            "kind": kind,
                        }
                    )
                amounts[kind] = amount
            if not amounts:
                skipped.append(sheet.title)
            groups.extend(
                {"sheet": sheet.title, "kind": kind, "value": cents(amount)}
                for kind, amount in amounts.items()
            )
    finally:
        workbook.close()
    if not groups:
        raise Invalid("Brak tabeli z nazwą produktu i wartością netto.")
    return {"groups": groups, "skipped": skipped, "missing": missing}
