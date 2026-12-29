import io
import json
import re
import subprocess
from pathlib import Path

from PIL import Image, ImageOps

from .parser import Invalid, cents, clean, iso, match

PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}
HEIF_EXTENSIONS = {".heic", ".heif"}
POLISH = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")
MONEY = r"-?(?:\d{1,3}(?:[ \u00a0]\d{3})+|\d+)[,.]\d{2}(?![\d%])"
ROW_NUMBER = re.compile(r"^\s*\d{1,4}[.)]?\s+")
QUANTITY_UNIT = re.compile(
    r"(?P<name>.+?)\s+(?P<qty>\d+(?:[,.]\d+)?)\s+"
    r"(?P<unit>szt\.?|kg|g|l|ml|op\.?|kpl\.?|m|usl\.?)\s+",
    re.IGNORECASE,
)
AMOUNT_COLUMNS = re.compile(
    r"cena(?: jednostkowa)?(?: netto| brutto)?|"
    r"(?:wartosc|kwota)(?: sprzedazy)? (?:netto|vat|brutto)"
)
NET_TOTAL = re.compile(
    rf"(?:\b(?:razem|suma|lacznie|ogolem)\s+(?:wartosc\s+)?netto|"
    rf"\b(?:wartosc|kwota)\s+netto\s+(?:razem|ogolem))\s*:?\s*({MONEY})"
)
NIP = re.compile(r"\bNIP\s*:?\s*((?:\d[ -]*){9}\d)(?!\d)", re.IGNORECASE)


def is_photo(name):
    return Path(name).suffix.lower() in PHOTO_EXTENSIONS


def decode_photo(name, raw):
    if Path(name).suffix.lower() in HEIF_EXTENSIONS:
        from pillow_heif import register_heif_opener

        register_heif_opener()
    try:
        with Image.open(io.BytesIO(raw)) as original:
            if original.format not in {"JPEG", "PNG", "WEBP", "HEIF"}:
                raise Invalid("Dodaj zdjęcie w formacie JPG, PNG, WebP lub HEIC.")
            if original.width * original.height > 55_000_000:
                raise Invalid(
                    "Zdjęcie jest za duże. Zrób je w mniejszej rozdzielczości."
                )
            return ImageOps.exif_transpose(original).convert("RGB")
    except (OSError, Image.DecompressionBombError) as exc:
        raise Invalid("Nie udało się otworzyć zdjęcia faktury.") from exc


def photo_preview(name, raw):
    image = decode_photo(name, raw)
    image.thumbnail((1800, 1800))
    output = io.BytesIO()
    image.save(output, "JPEG", quality=83)
    output.seek(0)
    return output


def scan_photo(name, raw):
    image = decode_photo(name, raw)
    image.thumbnail((2800, 2800))
    output = io.BytesIO()
    ImageOps.autocontrast(image.convert("L")).save(output, "PNG")
    try:
        result = subprocess.run(
            [
                "tesseract",
                "stdin",
                "stdout",
                "-l",
                "pol+eng",
                "--psm",
                "6",
                "-c",
                "preserve_interword_spaces=1",
            ],
            input=output.getvalue(),
            capture_output=True,
            check=True,
            timeout=30,
        )
        text = result.stdout.decode("utf-8", errors="replace")[:40_000]
    except (OSError, subprocess.SubprocessError):
        text = ""
    return read_photo_text(text)


def read_photo_text(text):
    rows = [line.strip() for line in text.splitlines() if line.strip()]
    plain = text.translate(POLISH)
    number = match(
        r"(?:numer\s+faktury|faktura(?:\s+(?:vat|nr))*(?:\s+korygujaca)?|\bnr\s+faktury)"
        r"\s*[:#]?\s*([\w./-]*\d[\w./-]*)\b",
        plain,
    )
    date = match(
        r"data\s+wystawienia\s*:?\s*(\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})",
        plain,
    )
    try:
        date = iso(date) if date else ""
    except Invalid:
        date = ""
    seller = ""
    for index, row in enumerate(rows):
        if row.translate(POLISH).casefold().startswith("sprzedawca"):
            detail = row[len("sprzedawca") :]
            after = re.split(r"\bnabywca\b", detail, maxsplit=1, flags=re.IGNORECASE)[
                0
            ].strip(" :")
            if after and not after.casefold().startswith("nip"):
                seller = clean(after)
            elif not detail.strip(" :") and index + 1 < len(rows):
                candidate = rows[index + 1]
                if not candidate.casefold().startswith(("nip", "nabywca")):
                    seller = clean(re.split(r"\s{2,}", candidate, maxsplit=1)[0])
            break
    nips = [re.sub(r"\D", "", nip) for nip in NIP.findall(text)]
    expected = NET_TOTAL.search(plain.casefold())
    return {
        "photo": True,
        "photoDraft": True,
        "number": number[:140],
        "date": date,
        "seller": seller[:140],
        "vendor": nips[0] if nips else "",
        "buyer": nips[1] if len(nips) > 1 else "",
        "expected": cents(expected[1]) if expected else None,
        "kind": "korygująca" if "korygujaca" in plain.casefold() else "",
        "lines": read_photo_lines(rows),
    }


def read_photo_lines(rows):
    net_column = None
    lines = []
    for row in rows:
        normalized = clean(row.translate(POLISH)).casefold()
        if "nazwa" in normalized:
            columns = AMOUNT_COLUMNS.findall(normalized)
            net_column = next(
                (
                    i
                    for i, col in enumerate(columns)
                    if col.endswith("netto") and not col.startswith("cena")
                ),
                None,
            )
            if net_column is not None:
                continue
        if net_column is None or not ROW_NUMBER.match(row):
            continue
        body = ROW_NUMBER.sub("", row, count=1)
        quantity = QUANTITY_UNIT.match(body.translate(POLISH))
        if quantity:
            name = clean(body[: quantity.end("name")])
            tail = body[quantity.end() :]
            qty, unit = quantity["qty"], quantity["unit"]
        else:
            head = re.search(MONEY, body)
            if not head:
                continue
            fields = re.split(r"\s{2,}", body[: head.start()].strip(), maxsplit=1)
            name, tail = clean(fields[0]), body[head.start() :]
            qty = match(r"^(\d+(?:[,.]\d+)?)\b", fields[1]) if len(fields) > 1 else ""
            unit = ""
        amounts = re.findall(MONEY, tail)
        if name and len(amounts) == len(columns):
            lines.append(
                {
                    "name": name[:240],
                    "qty": qty,
                    "unit": unit,
                    "value": cents(amounts[net_column]),
                }
            )
    return lines[:100]


def reviewed_photo(data, previous):
    number = clean(data.get("number"))[:140]
    seller = clean(data.get("seller"))[:140]
    if not number or not seller:
        raise Invalid("Wpisz numer faktury i nazwę sprzedawcy.")
    nips = [re.sub(r"[ -]", "", data.get(key, "")) for key in ("vendor", "buyer")]
    if any(nip and not re.fullmatch(r"[0-9]{10}", nip) for nip in nips):
        raise Invalid("NIP musi zawierać 10 cyfr.")
    lines = json.loads(data.get("lines", "null"))
    if not isinstance(lines, list) or not 1 <= len(lines) <= 100:
        raise Invalid("Dodaj od 1 do 100 pozycji faktury.")
    items = []
    for item in lines:
        if not isinstance(item, dict) or not all(
            isinstance(item.get(key), str) for key in ("name", "qty", "unit", "value")
        ):
            raise Invalid("Sprawdź dane pozycji faktury.")
        name = clean(item["name"])[:240]
        if not name or not item["value"].strip():
            raise Invalid("Uzupełnij nazwę i kwotę netto każdej pozycji.")
        items.append(
            {
                "name": name,
                "qty": clean(item["qty"])[:24],
                "unit": clean(item["unit"])[:16],
                "value": cents(item["value"]),
            }
        )
    return {
        "photo": True,
        "number": number,
        "date": iso(data.get("date", "")),
        "seller": seller,
        "vendor": nips[0],
        "buyer": nips[1],
        "kind": previous.get("kind", ""),
        "expected": cents(data["expected"]) if data.get("expected") else None,
        "lines": items,
    }
