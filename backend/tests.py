import json
from io import BytesIO
from unittest.mock import patch
from zipfile import ZipFile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from openpyxl import Workbook
from PIL import Image

from .categories import classify
from .jobs import enqueue, process_next
from .models import Invoice, Recipe, Restaurant
from .parser import parse
from .photo_invoice import read_photo_text
from .photo_layout import Word, read_photo_layout


class ImportTests(TestCase):
    def setUp(self):
        self.place = Restaurant.objects.create(name="Test", nip="0000000000")

    def test_mobile_invoice_photo_review_and_settlement(self):
        from django.contrib.auth.models import User

        text = """Faktura VAT nr FV/12/2026
Data wystawienia: 29.12.2026
Sprzedawca: Hurtownia
NIP: 1234567890
Nabywca: Restauracja
NIP: 0000000000
Lp. Nazwa towaru  Ilość  J.m.  Cena netto  Wartość netto  VAT  Wartość brutto
1 Mleko UHT  2 szt.  5,00  10,00  5%  10,50
2 Mleczko CIF  1 szt.  9,00  9,00  23%  11,07
Razem netto: 19,00
"""
        draft = read_photo_text(text)
        self.assertEqual(draft["number"], "FV/12/2026")
        self.assertEqual(draft["seller"], "Hurtownia")
        self.assertEqual(draft["date"], "2026-12-29")
        self.assertEqual(draft["expected"], 1900)
        self.assertEqual([row["value"] for row in draft["lines"]], [1000, 900])
        image = BytesIO()
        Image.new("RGB", (20, 20), "white").save(image, "JPEG")
        self.client.force_login(User.objects.create_superuser("photo-admin"))
        upload = self.client.post(
            "/api/upload",
            {
                "place": self.place.pk,
                "files": SimpleUploadedFile(
                    "faktura.jpg", image.getvalue(), "image/jpeg"
                ),
            },
        )
        self.assertEqual(upload.status_code, 200)
        with patch("backend.jobs.scan_photo", return_value=draft):
            self.assertTrue(process_next())
        job = self.place.invoice_set.get()
        self.assertEqual(job.status, "review")
        self.assertTrue(job.info["photoDraft"])
        preview = self.client.get(
            "/api/photo-preview", {"place": self.place.pk, "id": job.pk}
        )
        self.assertEqual(preview["Content-Type"], "image/jpeg")
        self.assertEqual(preview["Cache-Control"], "private, no-store")
        self.assertTrue(b"".join(preview.streaming_content).startswith(b"\xff\xd8"))
        retry = self.client.post(
            "/api/retry-photo", {"place": self.place.pk, "id": job.pk}
        )
        self.assertEqual(retry.status_code, 200)
        job.refresh_from_db()
        self.assertEqual(job.status, "queue")
        with patch("backend.jobs.scan_photo", return_value=read_photo_text("")):
            self.assertTrue(process_next())
        job.refresh_from_db()
        self.assertEqual(job.info["lines"], draft["lines"])
        form = {
            "id": job.pk,
            "place": self.place.pk,
            "direction": "purchase",
            "number": draft["number"],
            "date": draft["date"],
            "seller": draft["seller"],
            "vendor": draft["vendor"],
            "buyer": draft["buyer"],
            "expected": "19,00",
            "lines": json.dumps(
                [{**row, "value": str(row["value"] / 100)} for row in draft["lines"]]
            ),
        }
        verified = self.client.post("/api/photo-invoice", form)
        self.assertEqual(verified.status_code, 200, verified.content)
        self.assertEqual(verified.json()["status"], "ok")
        job.refresh_from_db()
        self.assertEqual(job.info["total"], 1900)
        self.assertEqual(
            [row["category"] for row in job.info["lines"]], ["Żywność", "Chemia"]
        )

    def test_photo_layout_reads_wrapped_columns_and_checks_net_total(self):
        boxes = [
            (0.72, 0.11, "Numer faktury"),
            (0.72, 0.14, "FV/7/2026"),
            (0.10, 0.20, "Sprzedawca"),
            (0.49, 0.20, "Nabywca"),
            (0.10, 0.23, "NIP: 1234567890"),
            (0.49, 0.23, "NIP: 0000000000"),
            (0.10, 0.25, "Nazwa: Hurtownia"),
            (0.49, 0.25, "Nazwa: Bistro"),
            (0.10, 0.34, "Data wystawienia, zgodnie z dokumentem: 29.12.2026"),
            (0.15, 0.55, "Nazwa towaru lub usługi"),
            (0.63, 0.55, "Miara"),
            (0.66, 0.55, "Stawka podatku"),
            (0.72, 0.57, "netto"),
            (0.80, 0.57, "brutto"),
            (0.15, 0.59, "Mleko UHT"),
            (0.58, 0.59, "2"),
            (0.63, 0.59, "szt."),
            (0.66, 0.59, "5%"),
            (0.82, 0.59, "10,50"),
            (0.15, 0.64, "Mleczko CIF"),
            (0.58, 0.64, "1"),
            (0.63, 0.64, "szt."),
            (0.66, 0.64, "23%"),
            (0.82, 0.64, "11,07"),
            (0.32, 0.72, "Kwota netto"),
            (0.50, 0.72, "Kwota VAT"),
            (0.68, 0.72, "Kwota brutto"),
            (0.40, 0.74, "19,00"),
            (0.58, 0.74, "2,57"),
            (0.76, 0.74, "21,57"),
        ]
        result = read_photo_layout([Word(x, y, 0.01, text) for x, y, text in boxes])
        self.assertEqual(
            (result["number"], result["date"], result["seller"]),
            ("FV/7/2026", "2026-12-29", "Hurtownia"),
        )
        self.assertEqual(result["expected"], 1900)
        self.assertEqual(
            [(row["name"], row["qty"], row["value"]) for row in result["lines"]],
            [("Mleko UHT", "2", 1000), ("Mleczko CIF", "1", 900)],
        )

    def test_batch_and_retry(self):
        data = BytesIO()
        with ZipFile(data, "w") as archive:
            for n in range(30):
                archive.writestr(
                    f"{n}.csv",
                    f"Data;Nr faktury;Nazwa;Wartość netto;Suma netto;NIP nabywcy;Dostawca\n"
                    f"01.11.2026;A{n};Mleko UHT;1,21;1,21;0000000000;Test",
                )
            archive.writestr("error.pdf", b"unknown")
        for _ in range(2):
            enqueue(self.place, [("paczka.zip", data.getvalue())])
            while process_next():
                pass
        self.assertEqual(Invoice.objects.filter(status="duplicate").count(), 30)
        self.assertEqual(Invoice.objects.filter(status="error").count(), 2)
        self.assertEqual(
            sum(d.info["total"] for d in Invoice.objects.filter(status="ok")), 3630
        )

    def test_sheet(self):
        out = BytesIO()
        book = Workbook()
        book.active.append(["Zakupy"])
        book.active.append(
            ["Towar", "Kwota netto", "Data wystawienia", "Numer faktury"]
        )
        book.active.append(["Mleczko CIF", 15.49, "2026-11-03", "F1"])
        book.active.append(["Razem", 15.49])
        book.save(out)
        d = parse("faktura.xlsx", out.getvalue())
        self.assertEqual(d["total"], 1549)
        self.assertEqual(classify(d["lines"][0]["name"]), "Chemia")
        self.assertEqual(classify("Mleczko kokosowe"), "Żywność")

    def test_corrective_xml(self):
        xml = b"""<Faktura xmlns="urn:example"><Fa><KodWaluty>PLN</KodWaluty>
        <P_1>2026-11-15</P_1><P_2>KOR/11</P_2><P_13_1>-25.11</P_13_1>
        <RodzajFaktury>KOR</RodzajFaktury>
        <FaWiersz><P_7>Frytki</P_7><P_11>42.11</P_11><StanPrzed>1</StanPrzed></FaWiersz>
        <FaWiersz><P_7>Frytki</P_7><P_11>17</P_11></FaWiersz></Fa></Faktura>"""
        d = parse("kor.xml", xml)
        self.assertEqual(d["total"], -2511)
        self.assertFalse(d.get("mismatch"))

    def test_private(self):
        self.assertEqual(self.client.get("/api/report?place=1").status_code, 401)
        self.assertEqual(self.client.post("/api/upload").status_code, 401)

    def test_multiple_sheets_confirmation_delete_and_access(self):
        from django.contrib.auth.models import User

        book = Workbook()
        for sheet, number in [
            (book.active, "F1"),
            (book.create_sheet(), "F1"),
            (book.create_sheet(), "F2"),
        ]:
            sheet.append(
                [
                    "Data",
                    "Nr faktury",
                    "Nazwa",
                    "Wartość netto",
                    "Suma netto",
                    "NIP nabywcy",
                    "Dostawca",
                ]
            )
            sheet.append(
                ["2026-11-01", number, "Mleko", 10, 10, self.place.nip, "Dostawca"]
            )
        output = BytesIO()
        book.save(output)
        files = [("listopad.xlsx", output.getvalue())]
        enqueue(self.place, files)
        process_next()
        self.assertEqual(
            sorted(self.place.invoice_set.values_list("info__total", flat=True)),
            [1000, 2000],
        )
        other = Restaurant.objects.create(name="Druga", nip="1111111111")
        enqueue(other, files)
        process_next()
        doc = other.invoice_set.get(info__number="F1")
        self.assertEqual(doc.status, "review")
        self.assertEqual(doc.info["crossRestaurant"], self.place.pk)
        user = User.objects.create_user("test@example.pl", password="test-haslo-start")
        other.users.add(user)
        self.client.force_login(user)
        self.assertEqual(
            self.client.get("/api/report", {"place": self.place.pk}).status_code, 404
        )
        form = {
            "id": doc.pk,
            "place": other.pk,
            "category": ["Żywność", "Żywność"],
            "direction": "purchase",
        }
        self.assertEqual(self.client.post("/api/change", form).status_code, 400)
        form["confirmPlace"] = "on"
        self.assertEqual(self.client.post("/api/change", form).status_code, 200)
        doc.refresh_from_db()
        self.assertEqual(doc.status, "ok")
        self.assertEqual(
            self.client.post("/api/change", {**form, "mode": "delete"}).status_code, 200
        )
        self.assertEqual(self.place.invoice_set.count(), 2)
        self.assertFalse(Invoice.objects.filter(pk=doc.pk).exists())
        self.assertEqual(
            self.client.post(
                "/api/password",
                {
                    "old": "test-haslo-start",
                    "password": "nowe-test-haslo",
                    "repeat": "nowe-test-haslo",
                },
            ).status_code,
            200,
        )
        user.refresh_from_db()
        self.assertTrue(user.check_password("nowe-test-haslo"))
        self.assertTrue(self.client.get("/api/session").json()["logged"])

    def test_inventory_in_invoice_queue_with_missing_price(self):
        book = Workbook()
        for sheet in [book.active, book.create_sheet("total")]:
            sheet.append(
                ["Nazwa", "Rodzaj towaru", "Ilość", "Cena netto", "Wartość netto"]
            )
            sheet.append(["Masło", "Nabiał", 2, 4, None])
            sheet.append(["Rolada", "Dania gotowe", 32, None, None])
        output = BytesIO()
        book.save(output)
        enqueue(self.place, [("grudzien.xlsx", output.getvalue())])
        process_next()
        doc = self.place.invoice_set.get()
        self.assertEqual(doc.status, "inventory")
        stock = doc.info["inventory"]
        self.assertEqual(stock["skipped"], ["total"])
        self.assertEqual(sum(g["value"] for g in stock["groups"]), 800)
        self.assertEqual(stock["missing"][0]["name"], "Rolada")

        from django.contrib.auth.models import User

        self.client.force_login(User.objects.create_superuser("stock-admin"))

        def assign(kind):
            return self.client.post(
                "/api/stock",
                {
                    "place": self.place.pk,
                    "id": doc.pk,
                    "start": "2026-12-01",
                    "end": "2026-12-31",
                    "kind": kind,
                },
            )

        self.assertEqual(assign("opening").status_code, 200)
        report = self.client.get("/api/report", {"place": self.place.pk}).json()
        info = report["docs"][0]["info"]
        self.assertEqual(info["stockTotals"]["food"], 800)
        self.assertEqual(info["stockTotals"]["food_missing"], 1)
        self.assertEqual(info["stockAssignment"]["kind"], "opening")
        self.assertEqual(assign("intermediate").status_code, 200)
        doc.refresh_from_db()
        self.assertEqual(doc.info["stockAssignment"]["kind"], "intermediate")

    def test_bulk_delete_is_atomic_and_restaurant_scoped(self):
        import json

        from django.contrib.auth.models import User

        self.client.force_login(User.objects.create_superuser("admin"))
        other = Restaurant.objects.create(name="Druga")
        first = self.place.invoice_set.create(name="A", source=b"A")
        second = self.place.invoice_set.create(name="B", source=b"B", status="reading")
        foreign = other.invoice_set.create(name="C", source=b"C")

        def delete(*docs):
            return self.client.post(
                "/api/delete",
                {"place": self.place.pk, "ids": json.dumps([doc.pk for doc in docs])},
            )

        self.assertEqual(delete(first, foreign).status_code, 400)
        self.assertEqual(delete(first, second).status_code, 400)
        self.assertEqual(self.place.invoice_set.count(), 2)
        second.status = "ok"
        second.save(update_fields=["status"])
        self.assertEqual(delete(first, second).status_code, 200)
        self.assertFalse(self.place.invoice_set.exists())
        self.assertTrue(other.invoice_set.filter(pk=foreign.pk).exists())

    def test_confirm_mismatched_invoice_and_categorize_lines(self):
        from django.contrib.auth.models import User

        self.client.force_login(User.objects.create_superuser("invoice-admin"))
        doc = self.place.invoice_set.create(
            name="faktura.pdf",
            source=b"source",
            status="review",
            info={
                "mismatch": True,
                "total": 226013,
                "expected": 226016,
                "lines": [{"name": "Towar", "value": 226013, "category": ""}],
            },
        )
        form = {
            "id": doc.pk,
            "place": self.place.pk,
            "category": "Żywność",
            "direction": "purchase",
        }
        self.assertEqual(self.client.post("/api/change", form).status_code, 400)
        form["confirmMismatch"] = "on"
        self.assertEqual(self.client.post("/api/change", form).status_code, 200)
        doc.refresh_from_db()
        self.assertEqual(doc.status, "ok")
        self.assertTrue(doc.info["mismatchAccepted"])
        self.assertEqual(doc.info["lines"][0]["category"], "Żywność")
        self.assertEqual(doc.info["total"], 226013)
        self.assertEqual(doc.info["expected"], 226016)

    def test_platform_roles_and_file_audit(self):
        import json

        from django.contrib.auth.models import Group, User
        from django.core.files.uploadedfile import SimpleUploadedFile

        from .models import AuditEvent
        from .roles import ADMIN_GROUP

        owner = User.objects.create_user(
            "owner@example.com", first_name="Anna", last_name="Nowak"
        )
        self.place.users.add(owner)
        self.client.force_login(owner)
        self.assertEqual(self.client.get("/admin/").status_code, 302)
        restaurant = self.client.get("/api/restaurants").json()["places"][0]
        self.assertEqual(restaurant["owners"], ["Anna Nowak"])
        self.assertEqual(
            self.client.post("/api/new", {"name": "Inna"}).status_code, 403
        )

        file = BytesIO()
        with ZipFile(file, "w") as archive:
            archive.writestr("faktura.csv", "test")
        response = self.client.post(
            "/api/upload",
            {
                "place": self.place.pk,
                "files": SimpleUploadedFile("paczka.zip", file.getvalue()),
            },
        )
        self.assertEqual(response.status_code, 200)
        doc = self.place.invoice_set.get(batch=response.json()["batch"])
        response = self.client.post(
            "/api/delete", {"place": self.place.pk, "ids": json.dumps([doc.pk])}
        )
        self.assertEqual(response.status_code, 200)
        upload = AuditEvent.objects.get(action="upload")
        self.assertEqual(upload.actor, owner.username)
        self.assertEqual(upload.details["pliki"], ["paczka.zip"])
        deletion = AuditEvent.objects.get(action="delete")
        self.assertEqual(deletion.details["dokumenty"][0]["plik"], "faktura.csv")

        owner.groups.add(Group.objects.create(name=ADMIN_GROUP))
        self.assertEqual(
            self.client.get("/api/session").json()["role"], "administrator"
        )
        self.assertEqual(
            self.client.post("/api/new", {"name": "Inna"}).status_code, 200
        )
        system = User.objects.create_superuser("system@example.com")
        self.client.force_login(system)
        self.assertEqual(self.client.get("/admin/auth/user/").status_code, 200)
        self.assertEqual(
            self.client.get(f"/admin/auth/user/{owner.pk}/change/").status_code, 200
        )
        self.assertEqual(
            self.client.get(f"/admin/auth/user/{system.pk}/change/").status_code, 200
        )
        self.assertEqual(
            self.client.get("/admin/backend/auditevent/?q=paczka").status_code, 200
        )
        self.assertEqual(
            self.client.get(
                f"/admin/backend/auditevent/{upload.pk}/delete/"
            ).status_code,
            403,
        )
        response = self.client.post(
            "/admin/auth/user/add/",
            {
                "username": "NOWY@example.com",
                "first_name": "Jan",
                "last_name": "Kowalski",
                "password1": "test-haslo-2026",
                "password2": "test-haslo-2026",
                "role": "owner",
                "Restaurant_users-TOTAL_FORMS": "0",
                "Restaurant_users-INITIAL_FORMS": "0",
            },
        )
        self.assertEqual(response.status_code, 302)
        self.assertTrue(
            User.objects.filter(
                username="nowy@example.com", is_superuser=False
            ).exists()
        )

    def test_import_splits_sales_and_purchases_by_nip(self):
        from django.contrib.auth.models import User

        self.client.force_login(User.objects.create_superuser("sales-admin"))
        headings = "Data;Nr faktury;Nazwa;Wartość netto;Suma netto;NIP nabywcy;NIP sprzedawcy;Dostawca\n"
        source = [
            ("zakup.csv", "01.11.2026;Z1;Mleko;10;10;0000000000;1111111111;Hurtownia"),
            (
                "sprzedaz.csv",
                "02.11.2026;S1;Burger;19;19;2222222222;0000000000;Restauracja",
            ),
            ("niejasna.csv", "03.11.2026;X1;Burger;19;19;3333333333;1111111111;Inna"),
        ]
        enqueue(self.place, [(name, (headings + row).encode()) for name, row in source])
        while process_next():
            pass
        result = self.client.get("/api/report", {"place": self.place.pk}).json()["docs"]
        self.assertEqual(
            {
                doc["info"]["number"]: (doc["status"], doc["info"]["direction"])
                for doc in result
            },
            {
                "Z1": ("ok", "purchase"),
                "S1": ("ok", "sale"),
                "X1": ("review", "unknown"),
            },
        )
        self.assertFalse(
            next(doc for doc in result if doc["info"]["number"] == "S1")["info"].get(
                "buyerMismatch"
            )
        )

    def test_import_daily_sales_report_and_prevent_double_import(self):
        csv_source = (
            "Data sprzedaży;Sprzedaż netto produktów spożywczych\n"
            "01.11.2026;1000,25\n02.11.2026;0\n"
        ).encode()
        enqueue(self.place, [("pos.csv", csv_source)])
        process_next()
        pos = self.place.invoice_set.get(status="sales_report")
        self.assertEqual(
            pos.info["dailySales"],
            [
                {"date": "2026-11-01", "value": 100025},
                {"date": "2026-11-02", "value": 0},
            ],
        )

        book = Workbook()
        book.active.append(["Data", "Sprzedaż spożywcza netto"])
        book.active.append(["2026-11-01", 1000.25])
        book.active.append(["2026-11-02", 0])
        book.create_sheet("Podsumowanie").append(["Data", "Sprzedaż spożywcza netto"])
        output = BytesIO()
        book.save(output)
        for _ in range(2):
            enqueue(self.place, [("pos.xlsx", output.getvalue())])
            process_next()
        self.assertEqual(
            self.place.invoice_set.filter(status="sales_report").count(), 2
        )
        self.assertEqual(self.place.invoice_set.filter(status="duplicate").count(), 1)

    def test_system_admin_can_delete_restaurant_with_documents(self):
        from datetime import date

        from django.contrib.auth.models import User

        from .models import AuditEvent

        owner = User.objects.create_user(username="owner-test")
        self.place.users.add(owner)
        doc = self.place.invoice_set.create(name="faktura.pdf", source=b"source")
        period = self.place.period_set.create(
            start=date(2026, 11, 1), end=date(2026, 11, 30)
        )
        other = Restaurant.objects.create(name="Inna")
        url = f"/admin/backend/restaurant/{self.place.pk}/delete/"
        self.client.force_login(owner)
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 302)
        self.assertTrue(Restaurant.objects.filter(pk=self.place.pk).exists())

        self.client.force_login(User.objects.create_superuser("system-test"))
        self.assertContains(self.client.get("/admin/backend/restaurant/"), url)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertTrue(Restaurant.objects.filter(pk=self.place.pk).exists())
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 302)
        self.assertFalse(Restaurant.objects.filter(pk=self.place.pk).exists())
        self.assertFalse(Invoice.objects.filter(pk=doc.pk).exists())
        self.assertFalse(self.place.period_set.filter(pk=period.pk).exists())
        self.assertTrue(User.objects.filter(pk=owner.pk).exists())
        self.assertTrue(Restaurant.objects.filter(pk=other.pk).exists())
        self.assertTrue(
            AuditEvent.objects.filter(
                restaurant=self.place.name,
                details__operacja="Usunięto restaurację",
            ).exists()
        )

    def test_login_persists_for_thirty_days_and_logout_clears_session(self):
        from django.contrib.auth.models import User

        email = "persistent@example.com"
        User.objects.create_user(email, password="test-haslo-2026")
        response = self.client.post(
            "/api/session",
            {"action": "login", "email": email, "password": "test-haslo-2026"},
        )
        self.assertTrue(response.json()["logged"])
        cookie = response.cookies["sessionid"]
        self.assertTrue(cookie["httponly"])
        self.assertGreaterEqual(int(cookie["max-age"]), 30 * 24 * 3600 - 1)
        self.assertLessEqual(int(cookie["max-age"]), 30 * 24 * 3600)
        self.assertTrue(self.client.get("/api/session").json()["logged"])
        self.client.post("/api/session", {"action": "logout"})
        self.assertFalse(self.client.get("/api/session").json()["logged"])


class RecipeTests(TestCase):
    def setUp(self):
        from django.contrib.auth.models import User

        self.author = User.objects.create_user("autor")
        self.colleague = User.objects.create_user("pracownik")
        self.outsider = User.objects.create_user("obcy")
        self.place = Restaurant.objects.create(name="Bistro")
        self.place.users.add(self.author, self.colleague)
        self.client.force_login(self.author)

    def form(self, name, kind, ingredients=None):
        return {
            "name": name,
            "kind": kind,
            "yield": "500" if kind == "sauce" else "2",
            "instructions": "Wymieszaj składniki.",
            "ingredients": json.dumps(
                ingredients or [{"name": "Jogurt", "quantity": "200,5", "unit": "g"}]
            ),
        }

    def share(self, recipe_id, *places):
        return self.client.post(
            f"/api/recipes/{recipe_id}",
            {"action": "share", "restaurants": json.dumps(places)},
        )

    def listed(self):
        return {
            entry["id"]: entry
            for entry in self.client.get("/api/recipes").json()["recipes"]
        }

    def test_two_dishes_reuse_one_sauce_in_separate_quantities(self):
        sauce = self.client.post("/api/recipes", self.form("Sos czosnkowy", "sauce"))
        self.assertEqual(sauce.status_code, 201)
        sauce_id = sauce.json()["recipe"]["id"]

        dish_ids = []
        for name, quantity in [("Burger", "35"), ("Wrap", "50")]:
            ingredients = [{"component": sauce_id, "quantity": quantity}]
            dish = self.client.post(
                "/api/recipes", self.form(name, "dish", ingredients)
            )
            self.assertEqual(dish.status_code, 201, dish.content)
            row = dish.json()["recipe"]["ingredients"][0]
            self.assertEqual(
                (row["componentName"], row["unit"]), ("Sos czosnkowy", "g")
            )
            self.assertEqual(row["quantity"], quantity + ".000")
            dish_ids.append(dish.json()["recipe"]["id"])

        other = Restaurant.objects.create(name="Drugi lokal")
        other.users.add(self.author)
        forbidden = Restaurant.objects.create(name="Brak dostępu")
        dish_id = dish_ids[0]
        self.assertEqual(self.share(dish_id, forbidden.pk).status_code, 400)
        self.assertEqual(self.share(dish_id, self.place.pk, other.pk).status_code, 200)
        sauce = self.listed()[sauce_id]
        self.assertEqual(sauce["sharedRestaurants"], [])
        self.assertEqual(sauce["restaurants"], [self.place.pk, other.pk])
        delete = self.client.post(f"/api/recipes/{sauce_id}", {"action": "delete"})
        self.assertEqual(delete.status_code, 400)

        self.client.force_login(self.colleague)
        self.assertEqual(set(self.listed()), {sauce_id, dish_id})
        self.assertEqual(self.listed()[sauce_id]["restaurants"], [self.place.pk])
        self.assertEqual(self.share(dish_id).status_code, 403)
        foreign = self.client.post(
            "/api/recipes", self.form("Danie pracownika", "dish", ingredients)
        )
        self.assertEqual(foreign.status_code, 400)
        self.client.force_login(self.author)
        self.assertEqual(self.share(dish_id, other.pk).status_code, 200)
        self.client.force_login(self.colleague)
        self.assertFalse(self.listed())
        other.delete()
        self.assertEqual(Recipe.objects.count(), 3)
        self.client.force_login(self.author)
        self.assertEqual(self.listed()[sauce_id]["restaurants"], [])

    def test_private_recipe_and_photo_access(self):
        image = BytesIO()
        Image.new("RGB", (20, 20)).save(image, "PNG")
        data = self.form("Danie Bistro", "dish")
        data["photo"] = SimpleUploadedFile("danie.png", image.getvalue(), "image/png")
        response = self.client.post("/api/recipes", data)
        self.assertEqual(response.status_code, 201, response.content)
        recipe = response.json()["recipe"]
        self.assertTrue(recipe["photo"])
        path = f"/api/recipes/{recipe['id']}"
        self.assertEqual(self.share(recipe["id"], self.place.pk).status_code, 200)

        private = self.client.post("/api/recipes", self.form("Moje danie", "dish"))
        self.assertEqual(private.status_code, 201)
        self.client.force_login(self.colleague)
        self.assertEqual(
            [row["id"] for row in self.client.get("/api/recipes").json()["recipes"]],
            [recipe["id"]],
        )
        photo = self.client.get(path + "/photo")
        self.assertEqual(photo["Content-Type"], "image/jpeg")
        self.assertGreater(len(b"".join(photo.streaming_content)), 0)
        self.assertEqual(self.client.post(path, {"action": "delete"}).status_code, 403)

        self.client.force_login(self.outsider)
        self.assertEqual(self.client.get("/api/recipes").json()["recipes"], [])
        self.assertEqual(self.client.get(path + "/photo").status_code, 404)
        self.client.logout()
        self.assertEqual(self.client.get(path + "/photo").status_code, 401)
