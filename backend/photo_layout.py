"""Read structured positions from OCR word boxes when text order is ambiguous."""

import re
from dataclasses import dataclass
from decimal import Decimal
from difflib import SequenceMatcher
from functools import lru_cache
from statistics import median

from .parser import Invalid, cents, clean, tax_base
from .photo_invoice import DATE, MONEY, POLISH, parse_photo_date, read_photo_text


@dataclass(frozen=True)
class Word:
    x: float
    y: float
    height: float
    text: str

    @property
    def label(self):
        return clean(self.text.translate(POLISH)).casefold()


@lru_cache(maxsize=1)
def layout_engine():
    from rapidocr_onnxruntime import RapidOCR

    return RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)


def recognize_layout(image):
    import numpy as np

    rgb = np.asarray(image.convert("RGB"))
    detected, _ = layout_engine()(rgb[:, :, ::-1].copy())
    return [
        Word(
            min(point[0] for point in box) / image.width,
            sum(point[1] for point in box) / (4 * image.height),
            (max(point[1] for point in box) - min(point[1] for point in box))
            / image.height,
            text,
        )
        for box, text, confidence in (detected or [])
        if confidence >= 0.48 and text.strip()
    ]


def group_rows(words):
    rows = []
    for word in sorted(words, key=lambda item: item.y):
        if rows and word.y - median(item.y for item in rows[-1]) <= max(
            0.004, word.height * 0.56
        ):
            rows[-1].append(word)
        else:
            rows.append([word])
    return [sorted(row, key=lambda item: item.x) for row in rows]


def label_like(text, label):
    return SequenceMatcher(None, text.strip(" :"), label).ratio() >= 0.75


def field_after_label(words, label, value_pattern):
    for header in words:
        if header.y > 0.55:
            continue
        direct = re.search(
            rf"\b{label}\b[^\n]{{0,100}}?({value_pattern})", header.label
        )
        if direct:
            return direct[1]
        if label_like(header.label, label):
            for word in words:
                if (
                    0 < word.y - header.y <= 0.04
                    and abs(word.x - header.x) < 0.18
                    and re.fullmatch(value_pattern, word.text.strip())
                ):
                    return word.text.strip()
    return ""


def party_fields(words, party, other):
    if not party:
        return "", ""
    name = nip = ""
    for word in sorted(words, key=lambda item: item.y):
        if not party.y < word.y < party.y + 0.11 or word.x < party.x - 0.025:
            continue
        if (
            other
            and other.x > party.x
            and abs(other.y - party.y) < 0.035
            and word.x >= other.x - 0.02
        ):
            continue
        if other and other.y > party.y + 0.035 and word.y >= other.y:
            continue
        label, separator, value = word.text.partition(":")
        label = label.translate(POLISH).casefold().strip()
        if separator and label_like(label, "nazwa"):
            name = clean(value)
        if separator and (
            label_like(label, "nip")
            or (word.y - party.y < 0.064 and re.fullmatch(r"[a-z0-9]{2,4}", label))
        ):
            digits = re.sub(r"[ -]", "", value).strip()
            if re.fullmatch(r"[0-9]{10}", digits):
                nip = digits
    return name, nip


def amount_of(word):
    value = word.text.replace("PLN", "").strip()
    if not re.fullmatch(MONEY, value):
        return None
    try:
        return cents(value)
    except Invalid:
        return None


def section_total(words, header):
    row = sorted(
        (word for word in words if abs(word.y - header.y) <= 0.012),
        key=lambda word: word.x,
    )
    right = next((word.x for word in row if word.x > header.x + 0.05), 1.0)
    amounts = [
        value
        for word in words
        if header.y + 0.007 < word.y < header.y + 0.065
        and header.x - 0.012 <= word.x < right
        and (value := amount_of(word)) is not None
    ]
    return sum(amounts) if amounts else None


def table_items(words, heading, end):
    start = heading.y + max(0.029, heading.height * 2.7)
    body = [word for word in words if start < word.y < end]
    right_headers = [
        word
        for word in words
        if heading.y - 0.012 < word.y < start and word.x > heading.x + 0.28
    ]
    gross_headings = [word for word in right_headers if "brutto" in word.label]
    if not gross_headings:
        return []
    gross = max(gross_headings, key=lambda word: word.x)
    rates = [
        word for word in right_headers if "stawka" in word.label and word.x < gross.x
    ]
    if not rates:
        return []
    rate = rates[0]
    net_left = (rate.x + gross.x) / 2
    unit_head = next((word for word in right_headers if word.label == "miara"), None)
    if unit_head:
        qty_left = unit_head.x - 0.067
    names = []
    items = []
    for row in group_rows(body):
        name_fragments = [
            word.text for word in row if heading.x - 0.022 <= word.x < heading.x + 0.19
        ]
        names.extend(name_fragments)
        gross_value = next(
            (
                value
                for word in reversed(row)
                if word.x >= gross.x - 0.013 and (value := amount_of(word)) is not None
            ),
            None,
        )
        vat = next(
            (
                word.text.strip()
                for word in row
                if rate.x - 0.015 <= word.x < net_left
                and re.fullmatch(r"\d{1,2}(?:[,.]\d+)?\s*%", word.text.strip())
            ),
            "",
        )
        if gross_value is None or not vat or not names:
            if items and name_fragments and not any(word.x >= rate.x for word in row):
                items[-1]["name"] = clean(
                    items[-1]["name"] + " " + " ".join(name_fragments)
                )[:240]
                names.clear()
            continue
        net = next(
            (
                value
                for word in row
                if net_left <= word.x < gross.x - 0.008
                and (value := amount_of(word)) is not None
            ),
            None,
        )
        from_gross = tax_base(str(Decimal(gross_value) / 100), None, vat)
        if net is None or abs(net - from_gross) > 2:
            net = from_gross
        quantity = unit = ""
        if unit_head:
            quantity = next(
                (
                    word.text
                    for word in row
                    if qty_left <= word.x < unit_head.x - 0.008
                    and re.fullmatch(r"\d+(?:[,.]\d+)?", word.text)
                ),
                "",
            )
            unit = next(
                (
                    word.text
                    for word in row
                    if unit_head.x - 0.008 <= word.x < rate.x - 0.005
                    and re.fullmatch(r"[\w.]{1,8}", word.text)
                ),
                "",
            )
        items.append(
            {
                "name": clean(" ".join(names))[:240],
                "qty": quantity,
                "unit": unit,
                "value": net,
            }
        )
        names.clear()
    return items[:100]


def read_photo_layout(words):
    text = "\n".join("  ".join(word.text for word in row) for row in group_rows(words))
    draft = read_photo_text(text)
    if not draft["number"]:
        draft["number"] = field_after_label(
            words, "numer faktury", r"[A-Z\w./-]*\d[\w./-]{1,29}"
        )
    if not draft["date"]:
        date = field_after_label(words, "data wystawienia", DATE)
        draft["date"] = parse_photo_date(date)
    seller = next(
        (word for word in words if label_like(word.label, "sprzedawca")), None
    )
    buyer = next((word for word in words if label_like(word.label, "nabywca")), None)
    name, vendor = party_fields(words, seller, buyer)
    _, buyer_nip = party_fields(words, buyer, seller)
    if name:
        draft["seller"] = name
    if vendor:
        draft["vendor"] = vendor
    if buyer_nip:
        draft["buyer"] = buyer_nip
    item_header = next(
        (
            word
            for word in words
            if "nazwa towaru" in word.label or "nazwa uslugi" in word.label
        ),
        None,
    )
    if item_header:
        footer = next(
            (
                word
                for word in words
                if word.y > item_header.y and "kwota netto" in word.label
            ),
            None,
        )
        if footer:
            total = section_total(words, footer)
            if total is not None:
                rows = table_items(words, item_header, footer.y - 0.015)
                if rows and abs(sum(item["value"] for item in rows) - total) <= 2:
                    draft["lines"] = rows
                    draft["expected"] = total
    return draft
