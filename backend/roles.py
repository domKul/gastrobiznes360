from .models import Restaurant

ADMIN_GROUP = "Administrator"
ROLE_CHOICES = (
    ("system", "Administrator systemu"),
    ("administrator", "Administrator"),
    ("owner", "Właściciel"),
)


def role_of(user):
    if user.is_superuser:
        return "system"
    if any(group.name == ADMIN_GROUP for group in user.groups.all()):
        return "administrator"
    return "owner"


def accessible_restaurants(user):
    places = Restaurant.objects.all()
    return places if user.is_superuser else places.filter(users=user)
