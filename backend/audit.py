from .models import AuditEvent


def record(user, action, restaurant=None, **details):
    AuditEvent.objects.create(
        actor=user.get_username(),
        restaurant=restaurant.name if restaurant else "",
        action=action,
        details=details,
    )


def delete_documents(user, restaurant, documents, queryset):
    record(
        user,
        AuditEvent.Action.DELETE,
        restaurant,
        liczba=len(documents),
        dokumenty=[{"id": doc.pk, "plik": doc.name} for doc in documents],
    )
    queryset.delete()
