from django.contrib.auth.models import User
from django.test import TestCase

from .models import Invoice, Period, Restaurant


class ReportEndpointsTests(TestCase):
    def setUp(self):
        self.place = Restaurant.objects.create(name="Bistro", nip="1111111111")
        self.other = Restaurant.objects.create(name="Inny lokal")
        user = User.objects.create_user("test-raport")
        self.place.users.add(user)
        self.client.force_login(user)

    def add(self, day, *, status="ok", **info):
        return Invoice.objects.create(
            restaurant=self.place,
            name="Dokument XML",
            info={"date": day, **info},
            status=status,
            source=b"source",
        )

    def get(self, action, **params):
        response = self.client.get(f"/api/{action}", {"place": self.place.pk, **params})
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_scoped_report_counts_corrections_sales_and_latest_pos(self):
        self.add(
            "2026-11-02",
            buyer="111-111-11-11",
            total=2100,
            lines=[
                {"name": "Mleko", "category": "Żywność", "value": 1500},
                {"name": "Kawa", "category": "Bar i napoje", "value": 600},
            ],
        )
        self.add(
            "2026-11-02",
            direction="purchase",
            total=-300,
            lines=[{"name": "Mleko", "category": "Żywność", "value": -300}],
        )
        self.add("2025-11-01", direction="purchase", total=999)
        self.add(
            "2026-11-03",
            vendor="1111111111",
            total=4400,
            lines=[{"name": "Danie", "category": "Żywność", "value": 4400}],
        )
        self.add(
            "2026-11-03",
            lines=[{"name": "Produkt", "category": "Żywność", "value": 1000}],
        )
        self.add(
            "",
            status="sales_report",
            dailySales=[{"date": "2026-11-02", "value": 3500}],
        )
        self.add(
            "",
            status="sales_report",
            dailySales=[
                {"date": "2026-11-02", "value": 4200},
                {"date": "2026-12-01", "value": 9000},
            ],
        )
        Period.objects.create(
            restaurant=self.place,
            start="2026-11-01",
            end="2026-11-30",
            values={"opening": 1200, "closing": 900},
        )
        span = {"start": "2026-11-01", "end": "2026-11-30"}
        report = self.get("report", **span)
        analytics = report["analytics"]
        self.assertEqual(analytics["purchaseCount"], 2)
        self.assertEqual(analytics["salesCount"], 1)
        self.assertEqual(analytics["invoiceFoodSales"], 4400)
        self.assertEqual((analytics["posSales"], analytics["posDays"]), (4200, 1))
        self.assertEqual(
            analytics["categories"], {"Żywność": 1200, "Bar i napoje": 600}
        )
        self.assertEqual(
            analytics["daily"], [{"date": "2026-11-02", "value": 1800, "food": 1200}]
        )
        self.assertEqual(report["metadata"]["issues"], 1)
        self.assertEqual(report["metadata"]["months"], ["2026-11", "2025-11"])
        self.assertEqual(report["docs"], [])
        self.assertEqual(
            report["periods"][0]["values"], {"opening": 1200, "closing": 900}
        )

        wide = self.get("report", start="2025-01-01", end="2026-12-31")["analytics"]
        self.assertTrue(wide["monthly"])
        self.assertEqual(
            [point["date"] for point in wide["daily"]], ["2025-11-01", "2026-11-01"]
        )

    def test_registry_pagination_and_export_preserve_filter_and_scope(self):
        docs = [
            self.add(
                f"2026-11-{i % 27 + 1:02d}",
                direction="purchase",
                total=100,
                lines=[
                    {
                        "name": "Śmietana",
                        "category": "Żywność",
                        "value": 100,
                        "qty": "2",
                        "unit": "l",
                    }
                ],
            )
            for i in range(45)
        ]
        self.add("2025-01-01", direction="purchase", total=99)
        other = Invoice.objects.create(
            restaurant=self.other, name="Prywatny", source=b"source"
        )
        params = {
            "start": "2026-11-01",
            "end": "2026-11-30",
            "mode": "docs",
            "category": "Żywność",
            "query": "ŚMIETANA",
        }
        first = self.get("documents", **params)
        second = self.get("documents", offset=40, **params)
        self.assertEqual(
            (first["total"], len(first["docs"]), len(second["docs"])), (45, 40, 5)
        )
        self.assertEqual(first["categoryTotal"], 4500)
        rows = first["docs"] + second["docs"]
        self.assertEqual({row["id"] for row in rows}, {doc.pk for doc in docs})
        self.assertNotIn("lines", rows[0]["info"])
        self.assertEqual(rows[0]["categoryValue"], 100)
        export = self.get("documents", export=1, **params)["docs"]
        self.assertEqual([row["id"] for row in export], [row["id"] for row in rows])
        self.assertEqual(export[0]["info"]["lines"][0]["name"], "Śmietana")
        self.assertEqual(
            self.get("documents", ids=1, **params)["ids"], [row["id"] for row in rows]
        )
        products = self.get("documents", products=1, **params)["products"]
        self.assertEqual((products[0]["quantity"], products[0]["total"]), (90, 4500))
        product = self.get(
            "documents", products=1, product=products[0]["key"], offset=40, **params
        )
        self.assertEqual((product["total"], len(product["lines"])), (45, 5))
        self.assertEqual(
            self.client.get(
                "/api/document", {"place": self.place.pk, "id": other.pk}
            ).status_code,
            404,
        )
