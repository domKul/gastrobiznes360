import io
import json
import os
import re
import subprocess
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter, ImageOps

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
    r"(?:wartosc|kwota)(?: sprzedazy)? (?:netto|vat|brutto)|\b(?:netto|brutto)\b"
)
NET_TOTAL = re.compile(
    rf"(?:\b(?:razem|suma|lacznie|ogolem)\s+(?:wartosc\w*\s+)?(?:sprzedazy\s+)?netto|"
    rf"\b(?:wartosc|kwota)\s+netto\s+(?:razem|ogolem))\s*:?\s*(?:PLN\s+)?({MONEY})"
)
DATE = r"(?:\d{4}\s*-\s*\d{2}\s*-\s*\d{2}|\d{2}\s*[./,:-]\s*\d{2}\s*[./,:-]\s*\d{4})"
NUMBER = r"([\w./-]*\d[\w./-]*)\b"
NIP = re.compile(r"\bNIP\s*:?\s*((?:\d[ -]*){9}\d)(?!\d)", re.IGNORECASE)
OCR_FIELDS = ("number", "date", "seller", "vendor", "buyer", "expected")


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


def recognize_text(image, mode):
    output = io.BytesIO()
    image.save(output, "PNG")
    try:
        result = subprocess.run(
            [
                "tesseract",
                "stdin",
                "stdout",
                "-l",
                "pol+eng",
                "--psm",
                str(mode),
                "-c",
                "preserve_interword_spaces=1",
            ],
            input=output.getvalue(),
            capture_output=True,
            check=True,
            timeout=12,
            env={**os.environ, "OMP_THREAD_LIMIT": "1"},
        )
        return result.stdout.decode("utf-8", errors="replace")[:40_000]
    except (OSError, subprocess.SubprocessError):
        return ""


def scan_photo(name, raw):
    image = decode_photo(name, raw)
    image.thumbnail((3000, 3000))
    gray = image.convert("L")
    plain = ImageOps.autocontrast(gray)
    draft = read_photo_text(recognize_text(plain, 6))
    if complete_reading(draft):
        return draft
    try:
        from .photo_layout import read_photo_layout, recognize_layout

        layout = read_photo_layout(recognize_layout(image))
    except (ImportError, OSError, RuntimeError, ValueError):
        layout = read_photo_text("")
    if complete_reading(layout):
        return layout

    background = gray.filter(ImageFilter.GaussianBlur(25))
    leveled = ImageChops.subtract(gray, background, offset=235)
    leveled = leveled.point(lambda pixel: min(255, max(0, (pixel - 150) * 3)))
    alternate = read_photo_text(recognize_text(leveled, 11))
    if complete_reading(alternate):
        return alternate
    plain.thumbnail((2300, 2300))
    return combine_readings(
        layout, draft, alternate, read_photo_text(recognize_text(plain, 3))
    )


def complete_reading(draft):
    return (
        all(draft[key] for key in ("number", "date", "seller"))
        and bool(draft["lines"])
        and draft["expected"] == sum(row["value"] for row in draft["lines"])
    )


def combine_readings(*readings):
    def score(draft):
        return (
            bool(complete_reading(draft)),
            bool(
                draft["lines"]
                and draft["expected"] == sum(row["value"] for row in draft["lines"])
            ),
            len(draft["lines"]),
            sum(draft[key] not in ("", None) for key in OCR_FIELDS),
        )

    ranked = sorted(readings, key=score, reverse=True)
    best = ranked[0].copy()
    for key in OCR_FIELDS:
        if best[key] in ("", None):
            values = {
                draft[key] for draft in ranked[1:] if draft[key] not in ("", None)
            }
            if len(values) == 1:
                best[key] = values.pop()
    return best


def parse_photo_date(date):
    normalized = re.sub(r"\s", "", date).replace(",", ".").replace(":", ".")
    try:
        return iso(normalized) if normalized else ""
    except Invalid:
        return ""


def read_photo_text(text):
    rows = [line.strip() for line in text.splitlines() if line.strip()]
    plain = text.translate(POLISH)
    header = "\n".join(rows[:30]).translate(POLISH)
    number = match(
        r"\b(?:numer\s+faktury|faktura(?:\s+(?:vat|nr))*(?:\s+korygujaca)?|nr\s+faktury)"
        rf"\s*[:#]?\s*{NUMBER}",
        header,
    )
    if not number and re.search(r"\bfaktura\b", header, re.IGNORECASE):
        number = match(rf"(?m)^numer[\t :#]*\s*{NUMBER}", header)
    date = match(rf"\b(?:data\s+)?wystawienia[ :|]*\s*({DATE})", header)
    if not date and re.search(r"\bwystawienia\b", header, re.IGNORECASE):
        dates = set(re.findall(DATE, "\n".join(header.splitlines()[:9])))
        if len(dates) == 1:
            date = dates.pop()
    date = parse_photo_date(date)
    seller = ""
    for index, row in enumerate(rows[:30]):
        party = re.match(r"^(sprzedawca|dostawca|wystawca)\b", row, re.IGNORECASE)
        if party:
            detail = row[party.end() :]
            after = re.split(r"\bnabywca\b", detail, maxsplit=1, flags=re.IGNORECASE)[
                0
            ].strip(" :")
            if after and not after.casefold().startswith("nip"):
                seller = clean(after)
            else:
                for candidate in rows[index + 1 : index + 5]:
                    if candidate.casefold().startswith("nabywca"):
                        break
                    if not candidate.casefold().startswith(("nip", "adres")):
                        seller = clean(re.split(r"\s{2,}", candidate, maxsplit=1)[0])
                        seller = re.sub(
                            r"^nazwa\s*:\s*", "", seller, flags=re.IGNORECASE
                        )
                        break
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
    for index, row in enumerate(rows):
        normalized = clean(row.translate(POLISH)).casefold()
        if "nazwa" in normalized or "opis pozycji" in normalized:
            following = []
            for candidate in rows[index + 1 : index + 3]:
                if ROW_NUMBER.match(candidate):
                    break
                following.append(candidate)
            heading = clean(" ".join([row, *following]).translate(POLISH)).casefold()
            columns = AMOUNT_COLUMNS.findall(heading)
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
