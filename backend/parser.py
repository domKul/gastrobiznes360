"""Import faktur w PLN. Wszystkie kwoty raportu są w groszach."""

import csv
import hashlib
import io
import re
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import pdfplumber
from openpyxl import load_workbook


class Invalid(ValueError):
    pass


class NoInvoiceTable(Invalid):
    pass


def clean(text):
    return " ".join(str(text if text is not None else "").split())


def number(value):
    v = Decimal(clean(value).replace(" ", "").replace(",", "."))
    if not v.is_finite() or abs(v) > 10**12:
        raise Invalid("Nieprawidłowa liczba.")
    return v


def cents(v):
    return int((number(v) * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def tax_base(gross, vat, rate):
    if vat:
        return cents(gross) - cents(vat)
    if rate.lower() in ["zw", "np", "zw."]:
        return cents(gross)
    return cents(number(gross) / (1 + number(rate.strip("%")) / 100))


def match(pattern, data):
    m = re.search(pattern, data, re.IGNORECASE)
    return clean(m[1]) if m else ""


def iso(v):
    for fmt in ("%d.%m.%Y", "%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(clean(v)[:10], fmt).date().isoformat()
        except ValueError:
            pass
    raise Invalid("Nie rozpoznano daty faktury.")


def pdf_data(data):
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        if len(pdf.pages) > 80:
            raise Invalid("Dokument ma ponad 80 stron.")
        p = pdf.pages[0]
        header = p.extract_text().split("Pozycje")[0]
        left = p.crop((0, 0, p.width / 2, p.height)).extract_text()
        right = p.crop((p.width / 2, 0, p.width, p.height)).extract_text()
        if "Krajowy System e-Faktur" not in header:
            raise Invalid("Potrzebny tekstowy PDF KSeF, nie skan.")
        tables = [t for page in pdf.pages for t in page.extract_tables()]
        return from_tables(header, tables, left, right)


def from_tables(header, tables, left, right):
    if "Kod waluty: PLN" not in header:
        raise Invalid("Sprawdź walutę. Obsługiwane są faktury w PLN.")
    result = {
        "number": match(r"Numer Faktury:\s*([^\n]+)", header),
        "ksef": match(r"Numer KSeF:\s*(\S+)", header),
        "date": iso(match(r"Data wystawienia.*?(\d\d\.\d\d\.\d{4})", header)),
        "seller": match(r"Nazwa:\s*([^\n]+)", left),
        "vendor": match(r"NIP:\s*(\d{10})", left),
        "buyer": match(r"NIP:\s*(\d{10})", right),
        "kind": match(r"\nFaktura (podstawowa|korygująca|rozliczeniowa)", header),
    }
    lines, totals, gross, controls, rates = [], [], [], [], set()
    for table in tables:
        keys = [clean(s).lower() for s in table[0]]
        for row in table[1:]:
            rec = dict(zip(keys, map(clean, row)))
            if "kwota netto" in rec and "stawka podatku" in rec and rec.get("lp."):
                totals.append(cents(rec["kwota netto"]))
                controls.append(cents(rec["kwota brutto"]))
            if "nazwa towaru lub usługi" not in rec or not any(rec.values()):
                continue
            if (
                lines
                and not rec.get("lp.")
                and rec["nazwa towaru lub usługi"]
                and sum(bool(c) for c in rec.values()) == 1
            ):
                lines[-1]["name"] += " " + rec["nazwa towaru lub usługi"]
                continue
            if not rec.get("lp.") or not rec["nazwa towaru lub usługi"]:
                raise Invalid("Niepełny wiersz tabeli pozycji.")
            v = rec.get("wartość sprzedaży netto")
            net = (
                cents(v)
                if v
                else tax_base(
                    rec["wartość sprzedaży brutto"],
                    rec.get("wartość sprzedaży vat"),
                    rec["stawka podatku"],
                )
            )
            sign = -1 if rec.get("stan przed", "").lower() == "tak" else 1
            if not v:
                gross.append(cents(rec["wartość sprzedaży brutto"]) * sign)
                rates.add(rec["stawka podatku"])
            lines.append(
                {
                    "name": rec["nazwa towaru lub usługi"],
                    "value": net * sign,
                    "qty": rec.get("ilość", ""),
                    "unit": rec.get("miara", ""),
                }
            )
    # Rozliczamy wyłącznie grosz zaokrąglenia przy jednej stawce i zgodnym brutto.
    diff = sum(totals) - sum(r["value"] for r in lines)
    if (
        totals
        and len(gross) == len(lines)
        and len(rates) == 1
        and sum(gross) == sum(controls)
        and abs(diff) == 1
        and len(lines) > 1
    ):
        largest = max(lines, key=lambda r: abs(r["value"]))
        largest["value"] += diff
        largest["rounding"] = diff
    result.update(lines=lines, expected=sum(totals) if totals else None)
    if result["kind"] not in ["podstawowa", "korygująca"]:
        result["warning"] = "Sprawdź rozliczenie zaliczek."
    return result


def xml_data(data):
    if b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper():
        raise Invalid("Niedozwolony typ dokumentu XML.")
    root = ET.fromstring(data)
    for node in root.iter():
        node.tag = node.tag.split("}")[-1]
    fa = root.find("Fa")
    if fa is None or fa.findtext("KodWaluty") != "PLN":
        raise Invalid("Oczekiwano faktury KSeF w PLN.")
    lines = []
    for row in fa.findall("FaWiersz"):
        v = row.findtext("P_11")
        net = (
            cents(v)
            if v
            else tax_base(
                row.findtext("P_11A"), row.findtext("P_11Vat"), row.findtext("P_12", "")
            )
        )
        lines.append(
            {
                "name": clean(row.findtext("P_7")),
                "qty": row.findtext("P_8B", ""),
                "unit": row.findtext("P_8A", ""),
                "value": -net if row.findtext("StanPrzed") == "1" else net,
            }
        )
    sums = [cents(n.text) for n in fa if n.tag.startswith("P_13_")]
    kind = fa.findtext("RodzajFaktury") or ""
    return {
        "kind": "korygująca"
        if kind.startswith("KOR")
        else "podstawowa"
        if kind == "VAT"
        else "",
        "number": clean(fa.findtext("P_2")),
        "date": iso(fa.findtext("P_1")),
        "seller": clean(root.findtext("Podmiot1/DaneIdentyfikacyjne/Nazwa")),
        "vendor": clean(root.findtext("Podmiot1/DaneIdentyfikacyjne/NIP")),
        "buyer": clean(root.findtext("Podmiot2/DaneIdentyfikacyjne/NIP")),
        "lines": lines,
        "expected": sum(sums) if sums else None,
        "warning": "" if kind in ("VAT", "KOR") else "Sprawdź rodzaj faktury.",
    }


def sheet_rows(rows):
    fields = {
        "name": (
            "nazwa",
            "nazwa towaru lub usługi",
            "produkt",
            "towar",
            "opis",
            "nazwa produktu",
        ),
        "value": (
            "wartość netto",
            "netto",
            "kwota netto",
            "wartość sprzedaży netto",
            "wartość netto [zł]",
        ),
        "date": ("data", "data wystawienia", "data faktury"),
        "number": ("nr", "nr faktury", "numer faktury", "faktura"),
        "qty": ("ilość", "ilosc"),
        "unit": ("jm", "j.m.", "jednostka", "miara"),
        "seller": ("dostawca", "sprzedawca"),
        "buyer": ("nip nabywcy",),
        "vendor": ("nip dostawcy", "nip sprzedawcy"),
        "expected": ("suma netto", "netto faktury"),
    }
    result, lines, cols = {}, [], {}
    for i, raw in enumerate(rows):
        if i > 15000:
            raise Invalid("Za dużo wierszy.")
        row = list(map(clean, raw))
        if not any(row):
            continue
        if not cols:
            found = {
                k: j
                for k, options in fields.items()
                for j, v in enumerate(row)
                if v.lower() in options
            }
            if {"date", "number", "value", "name"} <= found.keys():
                cols = found
            continue
        d = {k: row[j] if j < len(row) else "" for k, j in cols.items()}
        for k in ("date", "number", "seller", "buyer", "vendor", "expected"):
            if d.get(k):
                val = (
                    iso(d[k])
                    if k == "date"
                    else cents(d[k])
                    if k == "expected"
                    else d[k]
                )
                if k in result and result[k] != val:
                    raise Invalid("Umieść każdą fakturę w oddzielnym pliku.")
                result[k] = val
        if d["name"].lower() in ("suma", "razem", "ogółem"):
            result["expected"] = cents(d["value"])
            continue
        if not d["name"] and not d["value"]:
            continue
        lines.append(
            {
                "name": d["name"],
                "value": cents(d["value"]),
                "qty": d.get("qty", ""),
                "unit": d.get("unit", ""),
            }
        )
    if not cols:
        raise Invalid("Brak kolumn z datą, numerem faktury, nazwą i wartością netto.")
    return {**result, "lines": lines}


def workbook_invoices(data):
    with ZipFile(io.BytesIO(data)) as book:
        if sum(i.file_size for i in book.infolist()) > 60_000_000:
            raise Invalid("Zbyt duży skoroszyt.")
    wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    grouped, skipped = {}, []
    try:
        for sheet in wb.worksheets:
            if (
                sheet.title.strip().casefold()
                in {"total", "podsumowanie", "razem", "zestawienie zbiorcze"}
                and len(wb.worksheets) > 1
            ):
                skipped.append(sheet.title)
                continue
            try:
                doc = sheet_rows(sheet.values)
            except Invalid as exc:
                if str(exc).startswith("Brak kolumn"):
                    skipped.append(sheet.title)
                    continue
                raise Invalid(f"Arkusz {sheet.title}: {exc}") from exc
            key = tuple(
                doc.get(k, "") for k in ("vendor", "seller", "buyer", "number", "date")
            )
            if key not in grouped:
                grouped[key] = {**doc, "lines": [], "sheets": [], "controls": []}
            merged = grouped[key]
            merged["sheets"].append(sheet.title)
            merged["lines"].extend(doc["lines"])
            merged["controls"].append(doc.get("expected"))
    finally:
        wb.close()
    if not grouped:
        raise NoInvoiceTable(
            "Nie znaleziono tabeli faktur z datą, numerem, nazwą i kwotą netto. Spis magazynowy nie zawiera danych faktury."
        )
    for doc in grouped.values():
        controls = doc.pop("controls")
        actual = sum(line["value"] for line in doc["lines"])
        doc["expected"] = None
        if all(v is not None for v in controls):
            doc["expected"] = (
                controls[0]
                if len(set(controls)) == 1 and controls[0] == actual
                else sum(controls)
            )
        if skipped:
            doc["warning"] = (
                "Pominięte zakładki: "
                + ", ".join(skipped)
                + ". Sprawdź kompletność importu."
            )
        yield doc


def parse_all(name, data):
    if Path(name).suffix.lower() == ".xlsx":
        return [finalize(d, data) for d in workbook_invoices(data)]
    return [parse(name, data)]


def parse(name, data):
    ext = Path(name).suffix.lower()
    if ext == ".pdf":
        d = pdf_data(data)
    elif ext == ".xml":
        d = xml_data(data)
    elif ext == ".csv":
        s = data.decode("utf-8-sig")
        d = sheet_rows(
            csv.reader(io.StringIO(s), delimiter=";" if ";" in s[:1000] else ",")
        )
    elif ext == ".xlsx":
        docs = parse_all(name, data)
        if len(docs) != 1:
            raise Invalid("Skoroszyt zawiera kilka faktur.")
        return docs[0]
    else:
        raise Invalid("Nieobsługiwany format.")
    return finalize(d, data)


def finalize(d, data):
    if (
        not d.get("number")
        or not d.get("date")
        or not d["lines"]
        or any(not r["name"] for r in d["lines"])
    ):
        raise Invalid("Nie udało się odczytać danych faktury.")
    actual = sum(r["value"] for r in d["lines"])
    if d.get("expected") is None:
        d["warning"] = (
            d.get("warning", "") + " Brak niezależnej sumy netto. Sprawdź wartości."
        ).strip()
    elif actual != d["expected"]:
        d["warning"] = (
            f"Suma pozycji {actual / 100:.2f} zł różni się od sumy dokumentu {d['expected'] / 100:.2f} zł."
        )
        d["mismatch"] = True
    d["total"] = actual
    key = "|".join(
        [
            d.get("vendor") or d.get("seller") or hashlib.sha256(data).hexdigest(),
            d.get("buyer", ""),
            d["number"],
            d["date"],
        ]
    )
    d["identity"] = hashlib.sha256(key.encode()).hexdigest()
    return d
