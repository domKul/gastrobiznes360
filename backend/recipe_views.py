import io
import json
from collections import defaultdict
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import BooleanField, Case, Prefetch, Q, Value, When
from django.http import FileResponse, JsonResponse
from django.shortcuts import get_object_or_404
from PIL import Image, ImageOps

from .audit import record
from .models import AuditEvent, Recipe, RecipeIngredient, Restaurant

UNITS = ("g", "kg", "ml", "l", "szt.")
MAX_PHOTO_BYTES = 5 * 1024 * 1024


def accessible_restaurants(user):
    places = Restaurant.objects.all()
    return places if user.is_superuser else places.filter(users=user)


def visible_recipes(user):
    recipes = Recipe.objects.all()
    if user.is_superuser:
        return recipes
    return recipes.filter(
        Q(author=user)
        | Q(restaurants__users=user)
        | Q(used_by__recipe__restaurants__users=user)
    ).distinct()


def editable(recipe, user):
    return user.is_superuser or recipe.author_id == user.pk


def decimal_quantity(value):
    quantity = Decimal(str(value).strip().replace(",", "."))
    if (
        not quantity.is_finite()
        or not 0 < quantity < 10**7
        or quantity != quantity.quantize(Decimal("0.001"))
    ):
        raise ValueError(
            "Podaj dodatnią ilość z maksymalnie trzema miejscami po przecinku."
        )
    return quantity


def recipe_data(recipe, user, direct, inherited):
    return {
        "id": recipe.pk,
        "name": recipe.name,
        "kind": recipe.kind,
        "yield": str(recipe.yield_quantity),
        "instructions": recipe.instructions,
        "restaurants": sorted(direct | inherited),
        "sharedRestaurants": sorted(direct),
        "author": recipe.author_id,
        "photo": recipe.has_photo
        if hasattr(recipe, "has_photo")
        else bool(recipe.photo),
        "updated": recipe.updated.isoformat(),
        "editable": editable(recipe, user),
        "ingredients": [
            {
                "name": row.name,
                "quantity": str(row.quantity),
                "unit": row.unit,
                "component": row.component_id,
                "componentName": row.component.name if row.component_id else None,
            }
            for row in recipe.ingredients.all()
        ],
    }


def serialize_recipes(recipes, user):
    recipe_ids = [recipe.pk for recipe in recipes]
    places = accessible_restaurants(user).values("pk")
    shares = Recipe.restaurants.through.objects.filter(restaurant_id__in=places)
    direct, inherited = defaultdict(set), defaultdict(set)
    for recipe_id, place_id in shares.filter(recipe_id__in=recipe_ids).values_list(
        "recipe_id", "restaurant_id"
    ):
        direct[recipe_id].add(place_id)
    for sauce_id, place_id in RecipeIngredient.objects.filter(
        component_id__in=recipe_ids, recipe__restaurants__in=places
    ).values_list("component_id", "recipe__restaurants"):
        inherited[sauce_id].add(place_id)
    return [
        recipe_data(recipe, user, direct[recipe.pk], inherited[recipe.pk])
        for recipe in recipes
    ]


def read_photo(upload):
    if upload.size > MAX_PHOTO_BYTES:
        raise ValueError("Zdjęcie może mieć do 5 MB.")
    try:
        with Image.open(upload) as original:
            if original.format not in {"JPEG", "PNG", "WEBP"}:
                raise ValueError("Wybierz zdjęcie JPG, PNG lub WebP.")
            if original.width * original.height > 25_000_000:
                raise ValueError("Zdjęcie jest za duże. Zmniejsz jego rozdzielczość.")
            image = ImageOps.exif_transpose(original)
            image.thumbnail((1400, 1400))
            output = io.BytesIO()
            image.convert("RGB").save(output, "JPEG", quality=86, optimize=True)
            return output.getvalue()
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Nie udało się odczytać zdjęcia.") from exc


def ingredients_from_form(raw, recipe):
    items = json.loads(raw)
    if not isinstance(items, list) or not 1 <= len(items) <= 100:
        raise ValueError("Dodaj od 1 do 100 składników.")
    if not all(isinstance(item, dict) for item in items):
        raise ValueError("Sprawdź dane składników.")
    rows = []
    existing_components = (
        set(recipe.ingredients.values_list("component_id", flat=True))
        if recipe.pk
        else set()
    )
    for position, item in enumerate(items):
        component_id = item.get("component")
        quantity = decimal_quantity(item.get("quantity", ""))
        if component_id is not None:
            if (
                recipe.kind != Recipe.Kind.DISH
                or type(component_id) is not int
                or not 0 < component_id < 2**63
            ):
                raise ValueError("Sos z biblioteki można dodać jako składnik dania.")
            sauces = Recipe.objects.select_for_update().filter(
                pk=component_id, kind=Recipe.Kind.SAUCE
            )
            if component_id not in existing_components:
                sauces = (
                    sauces.filter(author_id=recipe.author_id)
                    if recipe.author_id
                    else sauces.none()
                )
            if not sauces.exists():
                raise ValueError("Wybierz sos ze swojej biblioteki.")
            rows.append(
                RecipeIngredient(
                    recipe=recipe,
                    component_id=component_id,
                    quantity=quantity,
                    unit="g",
                    position=position,
                )
            )
        else:
            name = str(item.get("name", "")).strip()
            unit = item.get("unit")
            if not name or len(name) > 140 or unit not in UNITS:
                raise ValueError("Wpisz nazwę i wybierz jednostkę każdego składnika.")
            rows.append(
                RecipeIngredient(
                    recipe=recipe,
                    name=name,
                    quantity=quantity,
                    unit=unit,
                    position=position,
                )
            )
    return rows


def save_recipe(request, recipe):
    data = request.POST
    name = data.get("name", "").strip()
    kind = data.get("kind")
    instructions = data.get("instructions", "").strip()
    if (
        not name
        or len(name) > 140
        or kind not in Recipe.Kind.values
        or len(instructions) > 12000
    ):
        raise ValueError("Sprawdź nazwę, rodzaj i długość instrukcji.")
    yield_quantity = decimal_quantity(data.get("yield", ""))
    if kind == Recipe.Kind.DISH and yield_quantity != int(yield_quantity):
        raise ValueError("Podaj liczbę całych porcji.")
    if recipe.pk and recipe.kind != kind and recipe.used_by.exists():
        raise ValueError("Najpierw odepnij sos od dań, które go używają.")
    recipe.name = name
    recipe.kind = kind
    recipe.instructions = instructions
    recipe.yield_quantity = yield_quantity
    rows = ingredients_from_form(data.get("ingredients", "[]"), recipe)
    if request.FILES.get("photo"):
        recipe.photo = read_photo(request.FILES["photo"])
    elif data.get("removePhoto") == "true":
        recipe.photo = None
    created = recipe.pk is None
    recipe.save()
    recipe.ingredients.all().delete()
    RecipeIngredient.objects.bulk_create(rows)
    record(
        request.user,
        AuditEvent.Action.RECIPE,
        receptura=recipe.name,
        operacja="Dodano" if created else "Zmieniono",
    )


def share_recipe(request, recipe):
    selected = json.loads(request.POST.get("restaurants", "null"))
    if not isinstance(selected, list) or not all(
        type(pk) is int and 0 < pk < 2**63 for pk in selected
    ):
        raise ValueError("Wybierz prawidłowe restauracje.")
    available = set(accessible_restaurants(request.user).values_list("pk", flat=True))
    selected = set(selected)
    if selected - available:
        raise ValueError("Wybierz restauracje, do których masz dostęp.")
    current = set(recipe.restaurants.values_list("pk", flat=True))
    added = selected - current
    if added:
        foreign_sauces = (
            Recipe.objects.filter(used_by__recipe=recipe)
            .exclude(author_id=recipe.author_id)
            .distinct()
            .prefetch_related("restaurants")
        )
        for sauce in foreign_sauces:
            if added.difference(place.pk for place in sauce.restaurants.all()):
                raise ValueError(
                    "Autor powiązanego sosu musi najpierw udostępnić go tym restauracjom."
                )
    updated = (current - available) | selected
    recipe.restaurants.set(updated)
    record(
        request.user,
        AuditEvent.Action.RECIPE,
        receptura=recipe.name,
        operacja="Zmieniono udostępnienie",
        restauracje=sorted(updated),
    )


def recipe_api(request, recipe_id=None):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Zaloguj się ponownie."}, status=401)
    visible = visible_recipes(request.user)
    if request.method == "GET" and recipe_id is None:
        ingredients = RecipeIngredient.objects.select_related("component").defer(
            "component__photo"
        )
        recipes = (
            visible.defer("photo")
            .annotate(
                has_photo=Case(
                    When(photo__isnull=False, then=Value(True)),
                    default=Value(False),
                    output_field=BooleanField(),
                )
            )
            .prefetch_related(Prefetch("ingredients", queryset=ingredients))
            .order_by("name", "pk")
        )
        return JsonResponse(
            {
                "recipes": serialize_recipes(recipes, request.user),
                "user": request.user.pk,
            }
        )
    if request.method != "POST":
        return JsonResponse({"error": "Niedozwolona metoda."}, status=405)
    try:
        with transaction.atomic():
            if recipe_id is None:
                recipe = Recipe(author=request.user)
            else:
                get_object_or_404(visible.only("pk"), pk=recipe_id)
                recipe = get_object_or_404(
                    Recipe.objects.select_for_update(), pk=recipe_id
                )
                if not editable(recipe, request.user):
                    return JsonResponse(
                        {
                            "error": "Tylko autor lub administrator systemu może zmienić recepturę."
                        },
                        status=403,
                    )
            if recipe_id and request.POST.get("action") == "delete":
                if recipe.used_by.exists():
                    raise ValueError("Najpierw odepnij sos od dań, które go używają.")
                record(
                    request.user,
                    AuditEvent.Action.RECIPE,
                    receptura=recipe.name,
                    operacja="Usunięto",
                )
                recipe.delete()
                return JsonResponse({"ok": True})
            if recipe_id and request.POST.get("action") == "share":
                share_recipe(request, recipe)
                return JsonResponse({"ok": True})
            save_recipe(request, recipe)
            return JsonResponse(
                {"recipe": serialize_recipes([recipe], request.user)[0]},
                status=201 if recipe_id is None else 200,
            )
    except (ValueError, InvalidOperation, OverflowError) as exc:
        message = (
            str(exc)
            if isinstance(exc, ValueError) and not isinstance(exc, json.JSONDecodeError)
            else "Sprawdź ilości i dane składników."
        )
        return JsonResponse({"error": message}, status=400)


def recipe_photo(request, recipe_id):
    recipe = (
        get_object_or_404(
            visible_recipes(request.user), pk=recipe_id, photo__isnull=False
        )
        if request.user.is_authenticated
        else None
    )
    if not recipe:
        return JsonResponse({"error": "Zaloguj się ponownie."}, status=401)
    if request.method != "GET":
        return JsonResponse({"error": "Niedozwolona metoda."}, status=405)
    response = FileResponse(io.BytesIO(recipe.photo), content_type="image/jpeg")
    response["Cache-Control"] = "private, no-store"
    return response
