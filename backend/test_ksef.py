import hashlib
import json
from datetime import timedelta
from io import BytesIO
from unittest.mock import patch
from zipfile import ZipFile

from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from django.contrib.auth.models import Group, User
from django.test import TestCase
from django.utils import timezone

from .jobs import process_next
from .ksef_client import KsefError, b64, records
from .ksef_sync import process_ksef
from .models import Invoice, KsefConnection, KsefInvoice, Restaurant
from .roles import ADMIN_GROUP

NIP = "1234567890"
NUMBER = "1234567890-20260101-000000000001-01"
XML = b"""<Faktura><Podmiot1><DaneIdentyfikacyjne><NIP>0987654321</NIP><Nazwa>Hurtownia</Nazwa></DaneIdentyfikacyjne></Podmiot1>
<Podmiot2><DaneIdentyfikacyjne><NIP>1234567890</NIP></DaneIdentyfikacyjne></Podmiot2>
<Fa><KodWaluty>PLN</KodWaluty><P_1>2026-01-01</P_1><P_2>FV/1</P_2><P_13_1>10.00</P_13_1>
<RodzajFaktury>VAT</RodzajFaktury><FaWiersz><P_7>Mleko</P_7><P_8A>szt.</P_8A><P_8B>2</P_8B><P_11>10.00</P_11></FaWiersz></Fa></Faktura>"""
META = {
    "ksefNumber": NUMBER,
    "invoiceNumber": "FV/1",
    "issueDate": "2026-01-01",
    "seller": {"name": "Hurtownia"},
}


class KsefTests(TestCase):
    def setUp(self):
        self.place = Restaurant.objects.create(name="Bistro", nip=NIP)
        self.user = User.objects.create_user("administrator-ksef")
        group, _ = Group.objects.get_or_create(name=ADMIN_GROUP)
        self.user.groups.add(group)
        self.place.users.add(self.user)
        self.client.force_login(self.user)

    def form(self, action, **data):
        return self.client.post(
            "/api/ksef", {"place": self.place.pk, "action": action, **data}
        )

    def connect(self, **data):
        return self.form(
            "save", **{"token": "testowy|token|ksef", "start": "2026-01-01", **data}
        )

    def sync(self, metadata=META):
        with (
            patch("backend.ksef_sync.KsefClient") as factory,
            patch("backend.ksef_sync.records") as package_records,
        ):
            factory.return_value.export.return_value = (
                {
                    "isTruncated": False,
                    "permanentStorageHwmDate": timezone.now().isoformat(),
                },
                bytes(32),
                bytes(16),
            )
            package_records.side_effect = [[(metadata, XML)], []]
            self.assertTrue(process_ksef())

    def test_owner_has_access_to_report_but_cannot_manage_ksef(self):
        self.assertEqual(self.connect().status_code, 200)
        owner = User.objects.create_user("wlasciciel-ksef")
        self.place.users.add(owner)
        self.client.force_login(owner)

        self.assertEqual(
            self.client.get("/api/report", {"place": self.place.pk}).status_code,
            200,
        )
        self.assertEqual(
            self.client.get("/api/ksef", {"place": self.place.pk}).status_code, 403
        )
        self.assertEqual(self.connect().status_code, 403)
        for action in ("sync", "disconnect", "assign"):
            with self.subTest(action=action):
                self.assertEqual(self.form(action).status_code, 403)

    def test_system_administrator_can_manage_ksef_without_restaurant_membership(self):
        self.client.force_login(User.objects.create_superuser("admin-systemu-ksef"))
        self.assertEqual(
            self.client.get("/api/ksef", {"place": self.place.pk}).status_code, 200
        )
        self.assertEqual(self.connect().status_code, 200)

    def test_opt_in_and_deduplication_after_document_deletion(self):
        self.assertEqual(self.connect().status_code, 200)
        saved = KsefConnection.objects.get(nip=NIP)
        self.assertNotIn("testowy|token|ksef", saved.encrypted_token)
        self.assertNotIn(
            "testowy|token|ksef",
            self.client.get("/api/ksef", {"place": self.place.pk}).content.decode(),
        )
        self.assertFalse(process_ksef())
        self.assertEqual(self.form("sync").status_code, 200)
        self.sync()
        self.assertTrue(process_next())
        invoice = Invoice.objects.get()
        self.assertEqual(
            (invoice.status, invoice.info["ksef"], invoice.info["total"]),
            ("ok", NUMBER, 1000),
        )
        self.assertEqual(invoice.info["direction"], "purchase")
        invoice.delete()
        self.assertEqual(self.form("sync").status_code, 200)
        self.sync()
        self.assertEqual(KsefInvoice.objects.count(), 1)
        self.assertFalse(Invoice.objects.exists())
        self.assertEqual(self.form("disconnect").status_code, 200)
        self.assertEqual(self.form("sync").status_code, 400)

    def test_shared_nip_requires_access_and_manual_assignment_without_idwew(self):
        second = Restaurant.objects.create(name="Drugi lokal", nip=NIP)
        self.assertEqual(self.connect().status_code, 403)
        second.users.add(self.user)
        self.assertEqual(self.connect().status_code, 200)
        self.assertEqual(self.form("sync").status_code, 200)
        self.sync()
        self.assertFalse(Invoice.objects.exists())
        entry = KsefInvoice.objects.get()
        self.assertIsNone(entry.assigned_at)
        self.assertEqual(
            self.client.post(
                "/api/ksef", {"place": second.pk, "action": "assign", "id": entry.pk}
            ).status_code,
            200,
        )
        self.assertTrue(process_next())
        queued = Invoice.objects.get()
        self.assertEqual(queued.restaurant, second)
        self.assertEqual(queued.status, "ok")

    def test_shared_nip_with_explicit_internal_id_routes_to_matching_restaurant(self):
        second = Restaurant.objects.create(
            name="Drugi lokal", nip=NIP, ksef_unit=NIP + "-00001"
        )
        second.users.add(self.user)
        self.assertEqual(
            self.connect(
                automatic="true",
                start=(timezone.localdate() - timedelta(days=1)).isoformat(),
            ).status_code,
            200,
        )
        self.sync(
            {
                **META,
                "thirdSubjects": [
                    {"identifier": {"type": "InternalId", "value": second.ksef_unit}}
                ],
            }
        )
        self.assertEqual(Invoice.objects.get().restaurant, second)
        connection = KsefConnection.objects.get()
        self.assertGreater(connection.next_run, timezone.now() + timedelta(minutes=25))
        self.assertIn("Subject2", connection.cursors)

    def test_package_is_reassembled_and_corruption_is_rejected(self):
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("_metadata.json", json.dumps({"invoices": [META]}))
            archive.writestr(NUMBER + ".xml", XML)
        raw = buffer.getvalue()
        key, iv = bytes(32), bytes(16)
        parts, contents = [], []
        for ordinal, section in enumerate((raw[:60], raw[60:]), 1):
            padder = padding.PKCS7(128).padder()
            encrypt = Cipher(algorithms.AES(key), modes.CBC(iv)).encryptor()
            encrypted = (
                encrypt.update(padder.update(section) + padder.finalize())
                + encrypt.finalize()
            )
            parts.append(
                {
                    "ordinalNumber": ordinal,
                    "method": "GET",
                    "url": "https://api-test.ksef.mf.gov.pl/package",
                    "partSize": len(section),
                    "partHash": b64(hashlib.sha256(section).digest()),
                    "encryptedPartSize": len(encrypted),
                    "encryptedPartHash": b64(hashlib.sha256(encrypted).digest()),
                }
            )
            contents.append(encrypted)
        package = {"parts": parts, "invoiceCount": 1, "compressionType": "Zip"}
        with patch("backend.ksef_client.request", side_effect=contents) as get:
            self.assertEqual(list(records(package, key, iv)), [(META, XML)])
            self.assertTrue(
                all("token" not in call.kwargs for call in get.call_args_list)
            )
        with (
            patch("backend.ksef_client.request", return_value=b"bad"),
            self.assertRaises(KsefError),
        ):
            list(records(package, key, iv))
