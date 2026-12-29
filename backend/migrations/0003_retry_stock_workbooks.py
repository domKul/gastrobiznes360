from django.db import migrations


def retry_stock_workbooks(apps, schema_editor):
    invoice = apps.get_model("backend", "Invoice")
    invoice.objects.filter(
        status="error",
        name__iendswith=".xlsx",
        reason__startswith="Nie znaleziono tabeli faktur z datą",
    ).update(status="queue", reason="")


class Migration(migrations.Migration):
    dependencies = [("backend", "0002_restaurant_users")]
    operations = [
        migrations.RunPython(retry_stock_workbooks, migrations.RunPython.noop)
    ]
