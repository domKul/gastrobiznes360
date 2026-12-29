import io
import json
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


def visible_recipes(user):
    recipes = Recipe.objects.all()
    if user.is_superuser:
        return recipes
    return recipes.filter(
        Q(restaurant__isnull=True, author=user) | Q(restaurant__users=user)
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


def recipe_data(recipe, user):
    return {
        "id": recipe.pk,
        "name": recipe.name,
        "kind": recipe.kind,
        "yield": str(recipe.yield_quantity),
        "instructions": recipe.instructions,
        "restaurant": recipe.restaurant_id,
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
                kind=Recipe.Kind.SAUCE, restaurant_id=recipe.restaurant_id
            )
            if not recipe.restaurant_id:
                sauces = sauces.filter(author_id=recipe.author_id)
            if not sauces.filter(pk=component_id).exists():
                raise ValueError(
                    "Wybierz sos z tej samej restauracji lub osobistej biblioteki."
                )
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
    restaurant_id = int(data["restaurant"]) if data.get("restaurant") else None
    if restaurant_id is not None and not 0 < restaurant_id < 2**63:
        raise ValueError("Wybierz prawidłową restaurację.")
    if restaurant_id and restaurant_id != recipe.restaurant_id:
        places = Restaurant.objects.all()
        if not request.user.is_superuser:
            places = places.filter(users=request.user)
        if not places.filter(pk=restaurant_id).exists():
            raise ValueError("Wybierz restaurację, do której masz dostęp.")
    if (
        recipe.pk
        and (recipe.restaurant_id != restaurant_id or recipe.kind != kind)
        and recipe.used_by.exists()
    ):
        raise ValueError("Najpierw odepnij sos od dań, które go używają.")
    recipe.name = name
    recipe.kind = kind
    recipe.instructions = instructions
    recipe.restaurant_id = restaurant_id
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
        recipe.restaurant,
        receptura=recipe.name,
        operacja="Dodano" if created else "Zmieniono",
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
                "recipes": [recipe_data(recipe, request.user) for recipe in recipes],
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
                    recipe.restaurant,
                    receptura=recipe.name,
                    operacja="Usunięto",
                )
                recipe.delete()
                return JsonResponse({"ok": True})
            save_recipe(request, recipe)
            return JsonResponse(
                {"recipe": recipe_data(recipe, request.user)},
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
