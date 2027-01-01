from django.db import models
from django.db.models.fields.json import KeyTextTransform
from django.db.models.functions import NullIf


class Restaurant(models.Model):
    name = models.CharField(max_length=100)
    nip = models.CharField(max_length=10, blank=True)
    ksef_unit = models.CharField(max_length=16, default="", db_default="", blank=True)
    users = models.ManyToManyField("auth.User", blank=True)

    def __str__(self):
        return self.name

    rules = models.JSONField(default=dict)

    class Meta:
        verbose_name = "restauracja"
        verbose_name_plural = "Restauracje"


class Invoice(models.Model):
    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE)
    name = models.CharField(max_length=255)
    source = models.BinaryField()
    digest = models.CharField(max_length=64, db_index=True)
    identity = models.CharField(max_length=64, default="", db_index=True)
    status = models.CharField(max_length=20, default="queue", db_index=True)
    reason = models.TextField(default="")
    batch = models.CharField(max_length=32)
    info = models.JSONField(default=dict)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = (
            models.Index(
                models.F("restaurant"),
                NullIf(KeyTextTransform("date", "info"), models.Value("")),
                name="invoice_place_date_idx",
            ),
            models.Index(
                fields=["restaurant", "status", "id"], name="invoice_place_status_idx"
            ),
            models.Index(
                fields=["restaurant", "batch"], name="invoice_place_batch_idx"
            ),
        )


class Period(models.Model):
    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE)
    start = models.DateField()
    end = models.DateField()
    values = models.JSONField(default=dict)

    class Meta:
        unique_together = ("restaurant", "start", "end")


class AuditEvent(models.Model):
    class Action(models.TextChoices):
        UPLOAD = "upload", "Przesłano pliki"
        DELETE = "delete", "Usunięto dokumenty"
        APPROVE = "approve", "Zatwierdzono fakturę"
        EXCLUDE = "exclude", "Wykluczono dokument"
        RESTORE = "restore", "Przywrócono dokument"
        STOCK = "stock", "Przypisano inwenturę"
        PERIOD = "period", "Zapisano dane okresu"
        RESTAURANT = "restaurant", "Dodano restaurację"
        LOGIN = "login", "Zalogowano"
        LOGOUT = "logout", "Wylogowano"
        PASSWORD = "password", "Zmieniono hasło"
        RECIPE = "recipe", "Receptury"
        ADMIN = "admin", "Zmiana w panelu administratora"

    created = models.DateTimeField(auto_now_add=True, db_index=True)
    actor = models.CharField(max_length=150)
    restaurant = models.CharField(max_length=100, blank=True)
    action = models.CharField(max_length=20, choices=Action.choices)
    details = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-id"]
        verbose_name = "zdarzenie"
        verbose_name_plural = "Logi działań"


class Recipe(models.Model):
    class Kind(models.TextChoices):
        DISH = "dish", "Danie"
        SAUCE = "sauce", "Sos"

    author = models.ForeignKey("auth.User", on_delete=models.SET_NULL, null=True)
    restaurants = models.ManyToManyField(Restaurant, blank=True, related_name="recipes")
    name = models.CharField(max_length=140)
    kind = models.CharField(max_length=5, choices=Kind.choices)
    yield_quantity = models.DecimalField(max_digits=10, decimal_places=3)
    instructions = models.TextField(blank=True)
    photo = models.BinaryField(null=True, editable=False)
    updated = models.DateTimeField(auto_now=True)


class RecipeIngredient(models.Model):
    recipe = models.ForeignKey(
        Recipe, on_delete=models.CASCADE, related_name="ingredients"
    )
    component = models.ForeignKey(
        Recipe, on_delete=models.RESTRICT, null=True, blank=True, related_name="used_by"
    )
    name = models.CharField(max_length=140, blank=True)
    quantity = models.DecimalField(max_digits=10, decimal_places=3)
    unit = models.CharField(max_length=5)
    position = models.PositiveSmallIntegerField()

    class Meta:
        ordering = ("position",)


class KsefConnection(models.Model):
    nip = models.CharField(max_length=10, unique=True)
    encrypted_token = models.TextField()
    start = models.DateField()
    automatic = models.BooleanField(default=False)
    cursors = models.JSONField(default=dict)
    next_run = models.DateTimeField(null=True, db_index=True)
    lease = models.UUIDField(null=True)
    lease_until = models.DateTimeField(null=True)
    last_sync = models.DateTimeField(null=True)
    last_count = models.PositiveIntegerField(default=0)
    error = models.TextField(blank=True)


class KsefInvoice(models.Model):
    connection = models.ForeignKey(KsefConnection, on_delete=models.CASCADE)
    number = models.CharField(max_length=64)
    reference = models.CharField(max_length=256, blank=True)
    issue_date = models.DateField(null=True)
    seller = models.CharField(max_length=240, blank=True)
    source = models.BinaryField(null=True)
    units = models.JSONField(default=list)
    assigned_at = models.DateTimeField(null=True)
    invoice = models.ForeignKey(Invoice, on_delete=models.SET_NULL, null=True)

    class Meta:
        constraints = (
            models.UniqueConstraint(
                fields=("connection", "number"), name="unique_ksef_invoice"
            ),
        )
