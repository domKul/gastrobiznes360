import csv
from decimal import InvalidOperation
from io import BytesIO, StringIO
from pathlib import Path
from zipfile import ZipFile

from openpyxl import load_workbook

from .parser import Invalid, cents, clean, iso


DATE_HEADERS = {"data", "data sprzedaży", "dzień sprzedaży"}
SALES_HEADERS = {"sprzedaż netto produktów spożywczych", "sprzedaż spożywcza netto"}


def read_sales_sheet(rows, location):
    for index, row in enumerate(rows, start=1):
        if index > 15000:
            raise Invalid(f"{location}: przekroczono limit wierszy.")
        headers = [clean(cell).casefold() for cell in row]
        date_col = next(
            (i for i, cell in enumerate(headers) if cell in DATE_HEADERS), None
        )
        sales_col = next(
            (i for i, cell in enumerate(headers) if cell in SALES_HEADERS), None
        )
        if date_col is not None and sales_col is not None:
            break
    else:
        return None

    days = {}
    for index, row in enumerate(rows, start=index + 1):
        if index > 15000:
            raise Invalid(f"{location}: przekroczono limit wierszy.")
        date = clean(row[date_col]) if date_col < len(row) else ""
        sales = clean(row[sales_col]) if sales_col < len(row) else ""
        if date.casefold() in {"razem", "suma", "ogółem"} or (not date and not sales):
            continue
        try:
            day, value = iso(date), cents(sales)
        except (Invalid, InvalidOperation) as exc:
            raise Invalid(
                f"{location}, wiersz {index}: sprawdź datę i kwotę netto sprzedaży."
            ) from exc
        if day in days:
            raise Invalid(
                f"{location}: data {day} występuje więcej niż raz. Podaj jedną sumę na dzień."
            )
        days[day] = value
    return days


def sales_report(name, data):
    suffix = Path(name).suffix.lower()
    if suffix not in {".csv", ".xlsx"}:
        return None
    if suffix == ".csv":
        text = data.decode("utf-8-sig")
        delimiter = ";" if ";" in text[:1000] else ","
        return collect_sales(
            [("Raport sprzedaży", csv.reader(StringIO(text), delimiter=delimiter))]
        )
    with ZipFile(BytesIO(data)) as archive:
        if sum(item.file_size for item in archive.infolist()) > 60_000_000:
            raise Invalid("Zbyt duży skoroszyt.")
    workbook = load_workbook(BytesIO(data), read_only=True, data_only=True)
    try:
        sheets = [
            (sheet.title, sheet.values)
            for sheet in workbook.worksheets
            if len(workbook.worksheets) == 1
            or sheet.title.strip().casefold() not in {"total", "razem", "podsumowanie"}
        ]
        return collect_sales(sheets)
    finally:
        workbook.close()


def collect_sales(sheets):
    days = {}
    recognized = False
    for location, rows in sheets:
        sheet_days = read_sales_sheet(rows, location)
        if sheet_days is None:
            continue
        recognized = True
        repeated = days.keys() & sheet_days.keys()
        if repeated:
            raise Invalid(
                f"{location}: data {min(repeated)} występuje w kilku arkuszach."
            )
        days.update(sheet_days)
    if not recognized:
        return None
    if not days:
        raise Invalid(
            "Raport sprzedaży ma nagłówki, ale nie zawiera kwot za żaden dzień."
        )
    return [{"date": date, "value": days[date]} for date in sorted(days)]
