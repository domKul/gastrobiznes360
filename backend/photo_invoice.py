import io
import json
import re
from pathlib import Path

from PIL import Image, ImageOps

from .parser import Invalid, cents, clean, iso

PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}
HEIF_EXTENSIONS = {".heic", ".heif"}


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
