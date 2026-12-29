from time import sleep

from django.core.management.base import BaseCommand

from backend.jobs import process_next


class Command(BaseCommand):
    def handle(self, *args, **kwargs):
        while True:
            if not process_next():
                sleep(0.55)
