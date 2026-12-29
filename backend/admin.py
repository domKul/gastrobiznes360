import json

from django import forms
from django.contrib import admin
from django.contrib.admin import AdminSite
from django.contrib.auth.admin import UserAdmin as DjangoUserAdmin
from django.contrib.auth.forms import UserChangeForm, UserCreationForm
from django.contrib.auth.models import Group, User
from django.db import transaction
from django.urls import reverse
from django.utils.html import format_html

from .audit import record
from .models import AuditEvent, Restaurant
from .roles import ADMIN_GROUP, ROLE_CHOICES, role_of


class PlatformAdmin(AdminSite):
    site_header = "GastroBiznes360 · Panel administratora"
    site_title = "Administracja GastroBiznes360"
    index_title = "Użytkownicy, restauracje i logi"

    def has_permission(self, request):
        return request.user.is_active and request.user.is_superuser


admin_site = PlatformAdmin(name="admin")


class AccountChangeForm(UserChangeForm):
    role = forms.ChoiceField(label="Rola", choices=ROLE_CHOICES)


class AccountCreationForm(UserCreationForm):
    username = forms.EmailField(label="Adres e-mail", max_length=150)
    role = forms.ChoiceField(label="Rola", choices=ROLE_CHOICES, initial="owner")
    first_name = forms.CharField(label="Imię", max_length=150)
    last_name = forms.CharField(label="Nazwisko", max_length=150)

    class Meta(UserCreationForm.Meta):
        fields = ("username", "first_name", "last_name")

    def clean_username(self):
        return self.cleaned_data["username"].lower()


class RestaurantAccess(admin.TabularInline):
    model = Restaurant.users.through
    verbose_name = "Dostęp do restauracji"
    verbose_name_plural = "Dostęp do restauracji"
    extra = 0


@admin.register(User, site=admin_site)
class UserAdmin(DjangoUserAdmin):
    form = AccountChangeForm
    add_form = AccountCreationForm
    fieldsets = (
        (
            None,
            {"fields": ("username", "first_name", "last_name", "email", "password")},
        ),
        ("Dostęp", {"fields": ("role", "is_active")}),
        ("Ostatnia aktywność", {"fields": ("last_login", "date_joined")}),
    )
    add_fieldsets = (
        (
            None,
            {
                "fields": (
                    "username",
                    "first_name",
                    "last_name",
                    "role",
                    "password1",
                    "password2",
                )
            },
        ),
    )
    readonly_fields = ("last_login", "date_joined")
    list_display = (
        "username",
        "get_full_name",
        "account_role",
        "restaurant_access",
        "is_active",
        "last_login",
    )
    list_filter = ("is_active",)
    inlines = [RestaurantAccess]
    actions = None

    @admin.display(description="Rola")
    def account_role(self, obj):
        return dict(ROLE_CHOICES)[role_of(obj)]

    @admin.display(description="Restauracje")
    def restaurant_access(self, obj):
        if obj.is_superuser:
            return "Wszystkie"
        return ", ".join(place.name for place in obj.restaurant_set.all()) or "Brak"

    def get_queryset(self, request):
        return (
            super().get_queryset(request).prefetch_related("restaurant_set", "groups")
        )

    def get_form(self, request, obj=None, **kwargs):
        form = super().get_form(request, obj, **kwargs)
        if obj:
            form.base_fields["role"].initial = role_of(obj)
            if obj.pk == request.user.pk:
                for key in ("role", "is_active", "username"):
                    form.base_fields[key].disabled = True
        return form

    def save_model(self, request, obj, form, change):
        role = form.cleaned_data["role"]
        obj.is_superuser = obj.is_staff = role == "system"
        if not change:
            obj.email = obj.username
        super().save_model(request, obj, form, change)
        group, _ = Group.objects.get_or_create(name=ADMIN_GROUP)
        if role == "administrator":
            obj.groups.add(group)
        else:
            obj.groups.remove(group)

    def has_delete_permission(self, request, obj=None):
        return (
            obj is None or obj.pk != request.user.pk
        ) and super().has_delete_permission(request, obj)

    def log_addition(self, request, obj, message):
        record(
            request.user,
            AuditEvent.Action.ADMIN,
            operacja="Dodano konto",
            konto=obj.username,
            rola=self.account_role(obj),
        )
        return super().log_addition(request, obj, message)

    def log_change(self, request, obj, message):
        record(
            request.user,
            AuditEvent.Action.ADMIN,
            operacja="Zmieniono konto",
            konto=obj.username,
            rola=self.account_role(obj),
        )
        return super().log_change(request, obj, message)

    def log_deletions(self, request, queryset):
        for obj in queryset:
            record(
                request.user,
                AuditEvent.Action.ADMIN,
                operacja="Usunięto konto",
                konto=obj.username,
            )
        return super().log_deletions(request, queryset)


@admin.register(Restaurant, site=admin_site)
class RestaurantAdmin(admin.ModelAdmin):
    fields = ("name", "nip", "users")
    filter_horizontal = ("users",)
    list_display = ("name", "nip", "delete_link")
    search_fields = ("name", "nip")

    @admin.display(description="Akcje")
    def delete_link(self, obj):
        url = reverse("admin:backend_restaurant_delete", args=[obj.pk])
        return format_html(
            '<a href="{}" aria-label="Usuń restaurację {}">Usuń</a>', url, obj.name
        )

    def delete_model(self, request, obj):
        with transaction.atomic():
            Restaurant.objects.select_for_update().get(pk=obj.pk)
            super().delete_model(request, obj)

    def delete_queryset(self, request, queryset):
        with transaction.atomic():
            list(
                queryset.select_for_update().order_by("pk").values_list("pk", flat=True)
            )
            super().delete_queryset(request, queryset)

    def log_change(self, request, obj, message):
        record(
            request.user, AuditEvent.Action.ADMIN, obj, operacja="Zmieniono restaurację"
        )
        return super().log_change(request, obj, message)

    def log_addition(self, request, obj, message):
        record(request.user, AuditEvent.Action.RESTAURANT, obj)
        return super().log_addition(request, obj, message)

    def log_deletions(self, request, queryset):
        for obj in queryset:
            record(
                request.user,
                AuditEvent.Action.ADMIN,
                obj,
                operacja="Usunięto restaurację",
            )
        return super().log_deletions(request, queryset)


@admin.register(AuditEvent, site=admin_site)
class AuditEventAdmin(admin.ModelAdmin):
    list_display = ("created", "action", "actor", "restaurant", "details_preview")
    list_filter = ("action", "created")
    search_fields = ("actor", "restaurant", "details")
    date_hierarchy = "created"
    readonly_fields = ("created", "action", "actor", "restaurant", "details_preview")
    fields = readonly_fields

    @admin.display(description="Szczegóły")
    def details_preview(self, obj):
        return json.dumps(obj.details, ensure_ascii=False) if obj.details else "—"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
