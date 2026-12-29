from itertools import islice

from django.db import migrations, models


def copy_restaurant_shares(apps, schema_editor):
    Recipe = apps.get_model("backend", "Recipe")
    db = schema_editor.connection.alias
    Share = Recipe.restaurants.through
    recipes = (
        Recipe.objects.using(db)
        .exclude(restaurant_id=None)
        .values_list("pk", "restaurant_id")
        .iterator()
    )
    while batch := list(islice(recipes, 1000)):
        Share.objects.using(db).bulk_create(
            [Share(recipe_id=recipe, restaurant_id=place) for recipe, place in batch]
        )


class Migration(migrations.Migration):
    dependencies = (("backend", "0006_alter_auditevent_action_recipe_recipeingredient"),)

    operations = (
        migrations.AddField(
            model_name="recipe",
            name="restaurants",
            field=models.ManyToManyField(
                blank=True, related_name="recipes", to="backend.restaurant"
            ),
        ),
        migrations.RunPython(copy_restaurant_shares),
        migrations.RemoveField(model_name="recipe", name="restaurant"),
    )
